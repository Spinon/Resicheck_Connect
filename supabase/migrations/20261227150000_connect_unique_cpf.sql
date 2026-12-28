-- APP-007. One account per CPF. A new account needs a CPF that no other account
-- holds. The account still opens at once: no identity review gates the access.
-- Existing accounts, claims and duplicates are neither changed nor removed.
-- Publish the clients that ask for the CPF first. See supabase/maintenance/app007.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(78104,0);
do $$begin
 if current_user<>'postgres' or not exists(select 1 from pg_auth_members
   where roleid='connect_hmac_registration'::regrole and member='postgres'::regrole
    and admin_option and not inherit_option and not set_option)
 or not exists(select 1 from pg_namespace where nspname='private'
    and nspowner='connect_hmac_registration'::regrole)
 or to_regclass('account_exit.closed') is null
 then raise exception 'Unexpected registration owner';end if;
end$$;

-- The registration role learns only whether one account was closed.
create function account_exit.is_closed(p_subject uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from account_exit.closed where subject=p_subject)
$$;
revoke all on function account_exit.is_closed(uuid) from public,anon,authenticated,service_role;
grant usage on schema account_exit to connect_hmac_registration;
grant execute on function account_exit.is_closed(uuid) to connect_hmac_registration;

grant connect_hmac_registration to postgres with inherit false,set true;
set local role connect_hmac_registration;
do $check$begin
 if not exists(select 1 from pg_proc where oid='private.register_profile(uuid,text,text)'::regprocedure
   and proowner=current_user::regrole and md5(replace(prosrc,chr(13),''))='4f5e6b81f1c4c160e8c915bf0c54329b')
 then raise exception 'Unrecognized profile function';end if;
 -- Without a working key every new signup would fail. Stop here instead.
 -- Documentation number, nothing is stored.
 perform 1 from private.hmac_model_fingerprints('12345678909');
end$check$;

-- A refusal must survive its own request, or a signup without an account could
-- probe CPFs without limit. Neither the CPF nor its fingerprint is kept here.
create table private.cpf_refusals(
 id bigint generated always as identity primary key,
 subject uuid not null,refused_at timestamptz not null default clock_timestamp()
);
create index cpf_refusals_subject on private.cpf_refusals(subject,refused_at);
alter table private.cpf_refusals enable row level security;
revoke all on private.cpf_refusals from public,anon,authenticated,service_role;
revoke all on sequence private.cpf_refusals_id_seq from public,anon,authenticated,service_role;

-- Holders: verified identities and unverified claims. A closed account frees the
-- CPF. So does an unverified claim marked as disputed, so that a wrongful signup
-- cannot lock out the person for good.
create function private.cpf_fingerprint_held(p_subject uuid,p_version integer,p_fingerprint bytea)
returns boolean language sql volatile set search_path='' as $$
 select exists(select 1 from private.hmac_model_aliases a
   where a.key_version=p_version and a.fingerprint=p_fingerprint
    and a.subject<>p_subject and not account_exit.is_closed(a.subject))
 or exists(select 1 from private.hmac_model_pending_aliases a
   join private.hmac_model_pending p on p.request_id=a.request_id
   left join private.account_identity i on i.user_id=p.subject
   where a.key_version=p_version and a.fingerprint=p_fingerprint and p.subject<>p_subject
    and i.identity_state is distinct from 'disputed' and not account_exit.is_closed(p.subject))
$$;
create index hmac_model_pending_aliases_fingerprint
 on private.hmac_model_pending_aliases(key_version,fingerprint);

-- Every claim is written under hmac_model_lock, so two signups cannot both pass.
-- The trigger covers all writers, including correction and administrative reopening.
create function private.cpf_claim_guard() returns trigger
language plpgsql set search_path='' as $$
declare v_subject uuid;
begin
 perform private.hmac_model_lock();
 if exists(select 1 from private.hmac_model_pending_aliases a where a.request_id=new.request_id
   and a.key_version=new.key_version and a.fingerprint=new.fingerprint) then return new;end if;
 select p.subject into strict v_subject from private.hmac_model_pending p where p.request_id=new.request_id;
 -- Duplicates older than this rule already share a claim. They may receive the
 -- same CPF under a new key version. A new claim never shares one.
 if private.cpf_fingerprint_held(v_subject,new.key_version,new.fingerprint)
  and not exists(select 1 from private.hmac_model_pending_aliases a where a.request_id=new.request_id
   and private.cpf_fingerprint_held(v_subject,a.key_version,a.fingerprint))
 then perform private.hmac_model_fail('P0001');end if;
 return new;
end$$;
create trigger cpf_one_account before insert on private.hmac_model_pending_aliases
 for each row execute function private.cpf_claim_guard();
revoke all on function private.cpf_fingerprint_held(uuid,integer,bytea),private.cpf_claim_guard()
 from public,anon,authenticated,service_role;

create or replace function private.register_profile(p_request uuid,p_name text,p_cpf text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_subject uuid;v_name text:=btrim(p_name);v_new boolean;v_refusals integer;
begin
 perform private.registration_admit('profile',p_request);
 perform pg_advisory_xact_lock_shared(78104,0);
 v_subject:=private.onboarding_actor();
 if p_request is null or p_cpf is null or not coalesce(private.onboarding_text_valid(v_name,120,true),false)
 then perform private.hmac_model_fail('P0001'); end if;
 if p_cpf<>'' then perform private.hmac_model_lock();end if;
 perform pg_advisory_xact_lock(78103,hashtext(v_subject::text));
 if private.onboarding_actor() is distinct from v_subject then perform private.hmac_model_fail('P0001');end if;
 v_new:=not exists(select 1 from public.profiles where id=v_subject);
 -- An older account may repeat its own request without a CPF. A new one may not.
 if v_new and p_cpf='' then perform private.hmac_model_fail('P0001');end if;
 if p_cpf<>'' and not exists(select 1 from private.hmac_model_pending p where p.subject=v_subject) then
   if not private.onboarding_cpf_valid(p_cpf) then perform private.hmac_model_fail('P0001');end if;
   select count(*) into v_refusals from private.cpf_refusals r
    where r.subject=v_subject and r.refused_at>clock_timestamp()-interval '24 hours';
   -- Same answer for a CPF in use and for too many attempts. Returning, not
   -- raising, keeps the refusal on record.
   if v_refusals>=5 or exists(select 1 from private.hmac_model_fingerprints(p_cpf) f
      where private.cpf_fingerprint_held(v_subject,f.key_version,f.fingerprint)) then
     if v_refusals<5 then insert into private.cpf_refusals(subject) values(v_subject);end if;
     return jsonb_build_object('registration_state','not_started');
   end if;
 end if;
 if v_new then
   insert into public.profiles(id,display_name) values(v_subject,v_name);
   insert into private.accounts(user_id,state) values(v_subject,'active');
   insert into private.account_identity(user_id,contact_state) values(v_subject,'confirmed');
   insert into private.email_profiles(user_id,request_id) values(v_subject,p_request);
 elsif not exists(select 1 from private.email_profiles e join public.profiles p on p.id=e.user_id
    join private.accounts a using(user_id) join private.account_identity i using(user_id)
    where e.user_id=v_subject and e.request_id=p_request and p.display_name=v_name and a.state='active'
    and i.contact_state='confirmed' and i.identity_state<>'disputed') then
    perform private.hmac_model_fail('P0001');
 end if;
 if p_cpf<>'' then perform private.register_profile_before_limits(p_request,v_name,p_cpf);end if;
 return private.my_profile_registration();
exception when others or query_canceled or assert_failure then perform private.hmac_model_fail(sqlstate);return null;
end $$;

set local role postgres;
grant connect_hmac_registration to postgres with inherit false,set false;
do $$begin
 if exists(select 1 from pg_auth_members where roleid='connect_hmac_registration'::regrole
   and member='postgres'::regrole and (inherit_option or set_option))
 then raise exception 'Unexpected registration privileges'; end if;
end$$;
notify pgrst,'reload schema';
commit;
