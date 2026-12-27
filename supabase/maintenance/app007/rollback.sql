-- APP-007. Undo 20261227150000_connect_unique_cpf.sql. Accounts, claims and history stay.
-- After this, two accounts can hold the same CPF again.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(78104,0);
grant connect_hmac_registration to postgres with inherit false,set true;
set local role connect_hmac_registration;
drop trigger cpf_one_account on private.hmac_model_pending_aliases;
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
drop function private.cpf_claim_guard(),private.cpf_fingerprint_held(uuid,integer,bytea);
drop index private.hmac_model_pending_aliases_fingerprint;
drop table private.cpf_refusals;
set local role postgres;
revoke usage on schema account_exit from connect_hmac_registration;
drop function account_exit.is_closed(uuid);
grant connect_hmac_registration to postgres with inherit false,set false;
notify pgrst,'reload schema';
commit;
