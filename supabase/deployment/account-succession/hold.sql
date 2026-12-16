-- APP-199. Close the QA routes without purging any state or reviving accounts.
begin;
set local lock_timeout='3s';
select pg_advisory_xact_lock(900001,199);
lock table account_exit.principals,account_exit.closed in access exclusive mode;
do $stop$
begin
 if exists(select from account_exit.closed where auth_completed is null)
    or exists(select from platform_admin.capabilities where capability='account.delete')
    or exists(select from account_exit.cohorts where until_at>clock_timestamp())
    or exists(select from pg_auth_members where member=current_user::regrole and
       roleid='platform_admin_runtime'::regrole and (inherit_option or set_option))
 then raise exception 'Drain, remove QA capability and close cohort first'; end if;
end $stop$;
revoke execute on function account_exit.process(jsonb),public.connect_account_exit_v1(jsonb) from authenticated;
revoke execute on function account_exit.dispatch(uuid,uuid),public.connect_account_exit_dispatch_v1(uuid,uuid) from service_role;
grant platform_admin_runtime to postgres with inherit false,set true;
set local role platform_admin_runtime;
do $guard$
begin
 if not exists(select from pg_constraint where conrelid='platform_admin.capabilities'::regclass
  and conname='capabilities_capability_check' and replace(pg_get_constraintdef(oid),', ''account.delete''::text','')=$check$CHECK ((capability = ANY (ARRAY['membership.lookup'::text, 'membership.activate'::text, 'membership.revoke'::text, 'membership.change_role'::text, 'membership.audit:read'::text, 'moderation.account.suspend'::text, 'moderation.account.ban'::text, 'moderation.account.revoke'::text, 'moderation.company.suspend'::text, 'moderation.company.ban'::text, 'moderation.company.revoke'::text, 'feedback.review'::text, 'feedback.triage'::text, 'registration.pending.read'::text, 'directory.lookup'::text])))$check$)
 then raise exception 'Unexpected capability contract'; end if;
end $guard$;
alter table platform_admin.capabilities drop constraint capabilities_capability_check,
 add constraint capabilities_capability_check CHECK ((capability = ANY (ARRAY['membership.lookup'::text, 'membership.activate'::text, 'membership.revoke'::text, 'membership.change_role'::text, 'membership.audit:read'::text, 'moderation.account.suspend'::text, 'moderation.account.ban'::text, 'moderation.account.revoke'::text, 'moderation.company.suspend'::text, 'moderation.company.ban'::text, 'moderation.company.revoke'::text, 'feedback.review'::text, 'feedback.triage'::text, 'registration.pending.read'::text, 'directory.lookup'::text])));
set local role postgres;
grant platform_admin_runtime to postgres with inherit false,set false;
notify pgrst,'reload schema';
commit;
