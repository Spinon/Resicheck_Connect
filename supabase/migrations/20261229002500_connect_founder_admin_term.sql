-- APP-011. Owner decision 2026-12-28. Change only the accepted founding operator term.
-- Follow the ownership protocol of 20261201173143. No new enrolment or capability.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '3s';
set local statement_timeout = '20s';
select pg_advisory_xact_lock(3938276);

do $term$
declare
  old_term constant text := '2026-12-31T23:59:59+00:00';
  new_term constant text := 'infinity';
  who uuid;
  decision uuid;
  fn text;
  roles_before jsonb;
  roles_after jsonb;
  caps text;
  before_acl aclitem[];
  n integer;
begin
  if current_user <> 'postgres' or pg_has_role(current_user,'platform_admin_runtime','SET')
     or has_function_privilege('authenticated','public.my_operator_enrollment_v1()','EXECUTE')
     or has_function_privilege('authenticated','public.confirm_operator_enrollment_v1(uuid)','EXECUTE')
     or exists(select from pg_trigger where tgrelid in ('platform_admin.operators'::regclass,
               'operator_enrollment.designations'::regclass) and not tgisinternal)
  then raise exception 'Unexpected maintenance context'; end if;
  select jsonb_agg(to_jsonb(m) - 'oid' order by grantor,member) into roles_before
    from pg_auth_members m where roleid='platform_admin_runtime'::regrole;
  select pg_get_functiondef(oid),proacl into strict fn,before_acl from pg_proc
    where oid='connect_admin_identity.verified_actor()'::regprocedure and proowner=current_user::regrole
      and prosecdef and md5(prosrc)='138cdcaccbf33f484675984cd1654b8c';
  select d.subject,d.decision_ref into strict who,decision
    from operator_enrollment.designations d
    where encode(sha256(convert_to(d.subject::text||':'||d.decision_ref::text||':'||d.registration_request::text,'UTF8')),'hex')
            ='57011f27fa96b295b36af52c0b5823031056b71ec2e79ef9c5d954ac129cbb7a'
      and d.role_until=old_term::timestamptz
      and d.accepted_at is not null and d.accepted_session is not null
      and d.activated_at is not null and d.accept_until < clock_timestamp()
      and d.revoked_at is null and d.role_until>clock_timestamp()
      and exists(select from auth.users u join private.profile_registrations r on r.user_id=u.id
        join private.accounts a on a.user_id=u.id join private.account_identity i on i.user_id=u.id
        where u.id=d.subject and u.email_confirmed_at<=clock_timestamp() and u.deleted_at is null
          and (u.banned_until is null or u.banned_until<=clock_timestamp())
          and r.request_id=d.registration_request and r.pending_request_id=r.request_id
          and r.state='pending' and a.state='suspended' and i.identity_state='unconfirmed')
      and exists(select from auth.mfa_factors f where f.user_id=d.subject and f.status='verified' and f.factor_type='totp')
      and not exists(select from public.memberships m where m.user_id=d.subject and m.state in ('pending','active'))
      and moderation.first_operator_clear() is true
    for update of d;
  if position(quote_literal(who::text) in fn)=0 or position(quote_literal(decision::text) in fn)=0
  then raise exception 'Wrong designation'; end if;

  -- Existing owner membership only, SET for this DDL transaction, never inherited.
  grant platform_admin_runtime to postgres with inherit false, set true granted by postgres;
  set local role platform_admin_runtime;
  lock table platform_admin.operators in access exclusive mode;
  lock table platform_admin.capabilities in share mode;
  select string_agg(capability,',' order by capability collate "C") into caps
    from platform_admin.capabilities where actor_id=who;
  if caps is distinct from 'directory.lookup,feedback.review,feedback.triage,membership.activate,membership.audit:read,membership.change_role,membership.lookup,membership.revoke,moderation.account.ban,moderation.account.revoke,moderation.account.suspend,moderation.company.ban,moderation.company.revoke,moderation.company.suspend,registration.pending.read'
  then raise exception 'Operator scope changed'; end if;
  if not exists(select from pg_constraint where conrelid='platform_admin.operators'::regclass
        and conname='operators_valid_until_check' and pg_get_constraintdef(oid)='CHECK (isfinite(valid_until))')
  then raise exception 'Operator constraint changed'; end if;
  execute format($ddl$alter table platform_admin.operators
    add constraint operators_term_founder_only check
      (isfinite(valid_until) or (actor_id=%L::uuid and valid_until='infinity'::timestamptz)),
    drop constraint operators_valid_until_check$ddl$,who);
  update platform_admin.operators set valid_until=new_term::timestamptz
    where actor_id=who and valid_until=old_term::timestamptz;
  get diagnostics n=row_count;
  if n<>1 then raise exception 'Operator term mismatch'; end if;

  set local role postgres;
  grant platform_admin_runtime to postgres with inherit false, set false granted by postgres;

  if not exists(select from pg_constraint where conrelid='operator_enrollment.designations'::regclass
        and conname='designations_check1' and pg_get_constraintdef(oid)='CHECK ((isfinite(role_until) AND (role_until >= accept_until)))')
  then raise exception 'Designation constraint changed'; end if;
  execute format($ddl$alter table operator_enrollment.designations
    add constraint designations_term_founder_only check (role_until>=accept_until and
      (isfinite(role_until) or (role_until='infinity'::timestamptz and subject=%L::uuid and decision_ref=%L::uuid
       and accepted_at is not null and activated_at is not null))),
    drop constraint designations_check1$ddl$,who,decision);
  update operator_enrollment.designations set role_until=new_term::timestamptz
    where subject=who and decision_ref=decision and role_until=old_term::timestamptz;
  get diagnostics n=row_count;
  if n<>1 then raise exception 'Designation term mismatch'; end if;

  -- Preserve the full verifier, including the pinned subject, decision, MFA and revocation.
  execute replace(fn,quote_literal(old_term)||'::timestamptz',quote_literal(new_term)||'::timestamptz');
  select jsonb_agg(to_jsonb(m) - 'oid' order by grantor,member) into roles_after
    from pg_auth_members m where roleid='platform_admin_runtime'::regrole;
  if roles_before is distinct from roles_after or pg_has_role(current_user,'platform_admin_runtime','SET')
    or not exists(select from pg_proc where oid='connect_admin_identity.verified_actor()'::regprocedure
         and proowner=current_user::regrole and prosecdef and proacl is not distinct from before_acl
         and md5(prosrc)='354b750a53879ecfb7c26990441d9afc')
  then raise exception 'Unexpected privileges or verifier'; end if;
end $term$;
commit;
