-- APP-007. Account access and voluntary identity evidence are independent.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(78104,0);
do $$begin
 if current_user<>'postgres' or not exists(select 1 from pg_auth_members
   where roleid='connect_hmac_registration'::regrole and member='postgres'::regrole
    and admin_option and not inherit_option and not set_option)
 or exists(select 1 from pg_auth_members where roleid='connect_hmac_registration'::regrole
    and member='postgres'::regrole and (inherit_option or set_option))
 or not exists(select 1 from pg_namespace where nspname='private'
    and nspowner='connect_hmac_registration'::regrole)
 then raise exception 'Unexpected registration owner';end if;
end$$;
grant connect_hmac_registration to postgres with inherit false,set true;
set local role connect_hmac_registration;

do $check$
declare r record;
begin
 for r in select * from (values
   ('register_profile','59655324a90f29b4dfdf67efc65e5b65'),
   ('registration_profile_request','018241911164f2d7bebf048de28d4936'),
   ('my_profile_registration','b43b52f3d4f86faad09ac2a762cbd8fa')
 ) as x(name,pin) loop
  if not exists(select 1 from pg_proc where pronamespace='private'::regnamespace and proname=r.name
    and proowner=current_user::regrole and md5(replace(prosrc,chr(13),''))=r.pin) then
    raise exception 'Unrecognized profile function %',r.name;end if;
 end loop;
end $check$;

-- Only new, authenticated, email-confirmed signups get this receipt. No changes
-- to a pre-existing suspension, membership, admin capability or identity proof.
create table private.email_profiles(
 user_id uuid primary key references public.profiles(id),request_id uuid unique not null,
 created_at timestamptz not null default clock_timestamp()
);
alter table private.email_profiles enable row level security;
revoke all on private.email_profiles from public,anon,authenticated,service_role;

-- Operational registration for the company workflow. The identity queue
-- retains its own states, fingerprints and evidence IDs.
create view private.account_registrations as
 select p.id user_id,coalesce(e.request_id,r.request_id) request_id,
   case when a.state<>'active' or i.identity_state='disputed' then
     case when r.state='rejected' then 'rejected' else 'pending' end
    when e.user_id is not null and i.contact_state='confirmed' then 'approved'
    else r.state end as state
 from public.profiles p join private.accounts a on a.user_id=p.id
 join private.account_identity i on i.user_id=p.id
 left join private.email_profiles e on e.user_id=p.id
 left join private.profile_registrations r on r.user_id=p.id
 where e.user_id is not null or r.user_id is not null;
revoke all on private.account_registrations from public,anon,authenticated,service_role;

create view private.company_eligible_profiles as
 select r.* from private.account_registrations r join private.accounts a using(user_id)
 where a.state='active' and r.state='approved';
revoke all on private.company_eligible_profiles from public,anon,authenticated,service_role;

-- Only a consumed, correctly bound proof can display a badge. This is never
-- called by membership checks or company authorization.
create function private.identity_badge(subject_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
 select 1 from private.account_identity i
 join private.accounts a using(user_id)
 join private.profile_registrations r using(user_id)
 join private.hmac_model_identities h on h.subject=i.user_id
 join private.signup_lifecycle_events l on l.subject=i.user_id and l.request_id=r.request_id
 join private.signup_review_evidence e on e.evidence_id=l.evidence_id and e.subject=l.subject
  and e.request_id=l.request_id and e.consumed_by_operation=l.operation_id
 join private.signup_review_methods m on m.scope=e.scope and m.method=e.method and m.policy_version=e.policy_version
 where i.user_id=subject_id and i.identity_state='confirmed' and a.state='active' and r.state='approved'
 and l.action='approved' and e.scope='profile_identity' and e.decision='confirmed' and e.reviewer_id<>i.user_id
 and e.revoked_at is null and e.consumed_at between e.created_at and e.expires_at and not m.synthetic_only)
$$;
revoke all on function private.identity_badge(uuid) from public,anon,authenticated,service_role;
grant execute on function private.identity_badge(uuid) to postgres;

create or replace function private.my_profile_registration() returns jsonb
language plpgsql security definer set search_path='' as $$
declare subject uuid; result jsonb;
begin
 perform pg_advisory_xact_lock_shared(78104,0);
 subject:=private.onboarding_actor();
 select jsonb_build_object('profile_id',p.id,'display_name',p.display_name,'registration_state',r.state,
     'identity_state',i.identity_state,'identity_verified',private.identity_badge(p.id))
 into result from private.account_registrations r join public.profiles p on p.id=r.user_id
 join private.account_identity i on i.user_id=p.id where p.id=subject;
 return coalesce(result,jsonb_build_object('registration_state','not_started'));
end $$;

create or replace function private.registration_profile_request() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_subject uuid; result jsonb;
begin
 perform pg_advisory_xact_lock_shared(78104,0);
 v_subject:=private.onboarding_actor();
 select jsonb_build_object('request_id',r.request_id,'registration_state',r.state)
 into result from private.account_registrations r where r.user_id=v_subject;
 return coalesce(result,jsonb_build_object('request_id',null,'registration_state','not_started'));
exception when others or query_canceled or assert_failure then perform private.hmac_model_fail(sqlstate);return null;
end $$;

-- Keep the public RPC and its request budget. Empty CPF is the name-only
-- first login. The optional CPF branch still follows the HMAC enrolment path.
create or replace function private.register_profile(p_request uuid,p_name text,p_cpf text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare subject uuid;v_name text:=btrim(p_name);
begin
 perform private.registration_admit('profile',p_request);
 perform pg_advisory_xact_lock_shared(78104,0);
 subject:=private.onboarding_actor();
 if p_request is null or p_cpf is null or not coalesce(private.onboarding_text_valid(v_name,120,true),false)
 then perform private.hmac_model_fail('P0001'); end if;
 if p_cpf<>'' then perform private.hmac_model_lock();end if;
 perform pg_advisory_xact_lock(78103,hashtext(subject::text));
 if private.onboarding_actor() is distinct from subject then perform private.hmac_model_fail('P0001');end if;
 if not exists(select 1 from public.profiles where id=subject) then
   insert into public.profiles(id,display_name) values(subject,v_name);
   insert into private.accounts(user_id,state) values(subject,'active');
   insert into private.account_identity(user_id,contact_state) values(subject,'confirmed');
   insert into private.email_profiles(user_id,request_id) values(subject,p_request);
 elsif not exists(select 1 from private.email_profiles e join public.profiles p on p.id=e.user_id
    join private.accounts a using(user_id) join private.account_identity i using(user_id)
    where e.user_id=subject and e.request_id=p_request and p.display_name=v_name and a.state='active'
    and i.contact_state='confirmed' and i.identity_state<>'disputed') then
    perform private.hmac_model_fail('P0001');
 end if;
 if p_cpf<>'' then perform private.register_profile_before_limits(p_request,v_name,p_cpf);end if;
 return private.my_profile_registration();
exception when others or query_canceled or assert_failure then perform private.hmac_model_fail(sqlstate);return null;
end $$;

-- These substitutions preserve the deployed CNPJ checker, challenge, uniqueness,
-- vacancy and moderation predicates. Abort on source drift instead of overwriting it.
do $upgrade$
declare rec record; f pg_proc; ddl text; old text;
begin
 for rec in select * from (values
  ('register_profile_before_limits','b4df480e846396796ff1ce1184dbc836'),
  ('signup_approve_profile','704392a7af2c5f082c76dbeb5e71820f'),
  ('attest_profile_identity','2090d6ef42937acdcde7a0acad7dda5b'),
  ('request_company_before_correction','bca0bcfa9f77815fae04ea561140418a'),
  ('request_company_unversioned','d76b257df77ca7354ea7d435a509cdbe'),
  ('company_correction_resubmit_before_limits','908f7bea738bfe0dfaafb67cbf6a6aa2'),
  ('company_registry_job_session','0474f1be7cddfb21267a44de3a4d3499'),
  ('company_registry_manager_intent','ad1b9ad0790e5597e38cb3b7c5d92914'),
  ('finalize_registry_company','c9ba401a3249cdf7e11cbaf4b9686a51')
 ) as x(name,pin) loop
  select * into strict f from pg_proc where pronamespace='private'::regnamespace and proname=rec.name;
  if f.proowner<>current_user::regrole or md5(replace(f.prosrc,chr(13),''))<>rec.pin
   then raise exception 'Unexpected registration routine %',rec.name;end if;
  old:=replace(pg_get_functiondef(f.oid),chr(13),'');ddl:=old;
  if rec.name='register_profile_before_limits' then
    ddl:=replace(ddl,$find$a.state='suspended'$find$,$new$a.state='active'$new$);
    ddl:=replace(ddl,$find$elsif exists(select 1 from public.profiles where id=subject) then$find$,
      $new$elsif not exists(select 1 from private.email_profiles ep join public.profiles p on p.id=ep.user_id
         join private.accounts a using(user_id) join private.account_identity i using(user_id)
         where ep.user_id=subject and ep.request_id=p_request and p.display_name=v_name and a.state='active'
         and i.identity_state='unconfirmed') then$new$);
    ddl:=replace(ddl,$find$insert into public.profiles(id,display_name) values(subject,v_name);
    insert into private.accounts(user_id,state) values(subject,'suspended');
    insert into private.account_identity(user_id,format_state,contact_state) values(subject,'valid','confirmed');$find$,
      $new$update private.account_identity set format_state='valid' where user_id=subject;$new$);
    if strpos(ddl,'insert into private.accounts')>0 or strpos(ddl,'private.email_profiles')=0 then raise exception 'Unexpected profile path';end if;
  elsif rec.name in ('attest_profile_identity','signup_approve_profile') then
    ddl:=replace(ddl,$find$where user_id=p_subject and state='suspended'$find$,
                     $new$where user_id=p_subject and state='active'$new$);
    if rec.name='signup_approve_profile' then
      ddl:=replace(ddl,$find$update private.accounts set state='active' where user_id=p_subject;$find$,
        $new$perform 1 from private.accounts where user_id=p_subject and state='active' for update;
  if not found then perform private.hmac_model_fail('P0001');end if;$new$);
      if strpos(ddl,'update private.accounts')>0 then raise exception 'Verification must not change permissions'; end if;
    end if;
  else
    ddl:=replace(ddl,'private.profile_registrations ','private.company_eligible_profiles ');
    if rec.name in ('request_company_before_correction','company_correction_resubmit_before_limits') then
     ddl:=replace(ddl,'exists(select 1 from private.hmac_model_identities ',
       '(exists(select 1 from private.email_profiles e where e.user_id=r.user_id) or exists(select 1 from private.hmac_model_identities ');
     ddl:=replace(ddl,'subject=r.user_id)))) then','subject=r.user_id))))) then');
     if strpos(ddl,'private.email_profiles')=0 then raise exception 'Unexpected company path';end if;
    end if;
  end if;
  if ddl=old then raise exception 'No change for %',rec.name;end if;
  execute ddl;
 end loop;
end $upgrade$;

set local role postgres;
do $team$
declare ddl text;
begin
 ddl:=pg_get_functiondef('public.connect_team_v1(uuid,text,uuid,text,uuid,text,uuid,text)'::regprocedure);
 ddl:=replace(ddl,$pattern$'name',p.display_name))$pattern$,$updated$'name',p.display_name,'verified',private.identity_badge(p.id)))$updated$);
 ddl:=replace(ddl,'p.display_name as name,bool_or','p.display_name as name,private.identity_badge(m.user_id) as verified,bool_or');
 if strpos(ddl,'private.identity_badge(m.user_id)')=0 or strpos(ddl,'private.identity_badge(p.id)')=0 then
  raise exception 'Unexpected team projection';
 end if;
 execute ddl;
end $team$;
grant connect_hmac_registration to postgres with inherit false,set false;
do $$begin
 if exists(select 1 from pg_auth_members where roleid='connect_hmac_registration'::regrole
   and member='postgres'::regrole and (inherit_option or set_option))
 then raise exception 'Unexpected registration privileges'; end if;
end$$;
notify pgrst,'reload schema';
commit;
