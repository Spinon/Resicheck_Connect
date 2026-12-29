-- APP-011. Owner decision 2026-12-28. Restore original term without unrevoking.
-- Follow the ownership protocol of 20261201173143. No new enrolment or capability.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '3s';
set local statement_timeout = '20s';
select pg_advisory_xact_lock(3938276);

do $term$
declare
  old_term constant text := 'infinity';
  new_term constant text := '2026-12-31T23:59:59+00:00';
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
      and prosecdef and md5(prosrc)='354b750a53879ecfb7c26990441d9afc';
  select d.subject,d.decision_ref into strict who,decision
    from operator_enrollment.designations d
    where encode(sha256(convert_to(d.subject::text||':'||d.decision_ref::text||':'||d.registration_request::text,'UTF8')),'hex')
            ='57011f27fa96b295b36af52c0b5823031056b71ec2e79ef9c5d954ac129cbb7a'
      and d.role_until=old_term::timestamptz
      and d.accepted_at is not null and d.accepted_session is not null
      and d.activated_at is not null and d.accept_until < clock_timestamp()
      -- Revocation, if any, stays in force.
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


  update platform_admin.operators set valid_until=new_term::timestamptz
    where actor_id=who and valid_until=old_term::timestamptz;
  get diagnostics n=row_count;
  if n<>1 then raise exception 'Operator term mismatch'; end if;
  alter table platform_admin.operators add constraint operators_valid_until_check check (isfinite(valid_until)),
    drop constraint operators_term_founder_only;
  set local role postgres;
  grant platform_admin_runtime to postgres with inherit false, set false granted by postgres;


  update operator_enrollment.designations set role_until=new_term::timestamptz
    where subject=who and decision_ref=decision and role_until=old_term::timestamptz;
  get diagnostics n=row_count;
  if n<>1 then raise exception 'Designation term mismatch'; end if;
  alter table operator_enrollment.designations add constraint designations_check1
    check (isfinite(role_until) and role_until>=accept_until), drop constraint designations_term_founder_only;
  -- Preserve the full verifier, including the pinned subject, decision, MFA and revocation.
  execute replace(fn,quote_literal(old_term)||'::timestamptz',quote_literal(new_term)||'::timestamptz');
  select jsonb_agg(to_jsonb(m) - 'oid' order by grantor,member) into roles_after
    from pg_auth_members m where roleid='platform_admin_runtime'::regrole;
  if roles_before is distinct from roles_after or pg_has_role(current_user,'platform_admin_runtime','SET')
    or not exists(select from pg_proc where oid='connect_admin_identity.verified_actor()'::regprocedure
         and proowner=current_user::regrole and prosecdef and proacl is not distinct from before_acl
         and md5(prosrc)='138cdcaccbf33f484675984cd1654b8c')
  then raise exception 'Unexpected privileges or verifier'; end if;
end $term$;
commit;
