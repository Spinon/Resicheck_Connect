-- Only in the disconnected laboratory. Existing v1 routines come from the private fixture.
-- Match hosted ownership; represent only the exclusion columns of unrelated registries.
create schema membership_admin;
create table membership_admin.grants(actor_id uuid primary key);
create schema platform_admin;
create table platform_admin.operators(actor_id uuid primary key);
create schema connect_image_v2;
create table connect_image_v2.image_v2_principals(user_id uuid primary key);
create table private.audio_inspectors(user_id uuid primary key);
create table private.image_inspectors(user_id uuid primary key);
alter table private.membership_link_installation_v1 add column proof_windows_v1 jsonb default '{}';
insert into private.membership_link_installation_v1(source_hashes,functions,proof_windows_v1)
 values('{}','{}','{"baseline":{"state":"closed"}}');
grant usage on schema membership_admin,platform_admin,connect_image_v2,account_exit,private,auth to postgres;
grant select on membership_admin.grants,platform_admin.operators,connect_image_v2.image_v2_principals,
 account_exit.principals,private.audio_inspectors,private.image_inspectors,private.membership_link_policy_v1,
 private.membership_link_installation_v1,private.membership_secret_links_v1,private.staff_invitations,
 private.accounts,private.account_identity,private.company_controls,private.platform_grants,
 private.platform_review_grants,private.email_profiles,auth.users,auth.sessions,auth.mfa_amr_claims to postgres;
alter table private.staff_invitations owner to postgres;
do $$declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='private'::regnamespace
   and proname in ('membership_link_actor_live_v1','membership_link_issuer_live_v1',
     'active_actor','lock_accounts','company_active','accept_staff_invite','link_patient')
 loop execute format('alter function %s owner to postgres',f);end loop;
end$$;

-- Hosted v1 is closed also to service_role (not a default in some local images).
do $$declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace in ('private'::regnamespace,'public'::regnamespace)
   and proname like '%membership_secret_link%'
 loop execute format('revoke execute on function %s from service_role',f);end loop;
end$$;
