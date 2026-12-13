-- APP-285. Same split ownership as 20261109010823. No name backfill.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(900001,192);
do $$begin
 if current_user<>'postgres' or has_schema_privilege('postgres','private','create')
    or not exists(select from pg_auth_members where roleid='connect_hmac_registration'::regrole
      and member='postgres'::regrole and admin_option and not set_option and not inherit_option)
    or not exists(select from pg_class where oid='public.companies'::regclass
      and relowner='connect_hmac_registration'::regrole and relrowsecurity)
    or exists(select from pg_namespace where nspname='private' and nspowner<>'connect_hmac_registration'::regrole)
 then raise exception 'Unexpected company ownership';end if;
 -- These two bodies are replaced below. Refuse any different release.
 if (select count(*) from pg_proc p join (values
     ('private.membership_directory_search(text,uuid)'::regprocedure,'e6a7e50d75c0d6ba0918e4a72b5f66b7'),
     ('private.connect_own_staff_employer()'::regprocedure,'548bade6217d791041c65ea68e12a71f')
    ) expected(id,digest) on p.oid=expected.id
    where p.proowner=current_user::regrole and p.prosecdef and p.provolatile='s'
      and md5(replace(p.prosrc,chr(13),''))=expected.digest)<>2 then
   raise exception 'Unexpected company directory revision';
 end if;
end$$;
grant connect_hmac_registration to postgres with inherit false,set true;
set local role connect_hmac_registration;
alter table public.companies add column trade_name text
 check (trade_name is null or (trade_name=btrim(trade_name) and char_length(trade_name) between 1 and 160
       and trade_name !~ '[\x00-\x1f\x7f]' and trade_name ~ '[^[:space:]]'));

-- Serialize with the original admission path. A replay never overwrites a later edit.
create function private.register_company_trade_name(p_previous uuid,p_request uuid,p_name text,
 p_address text,p_phone text,p_cnpj text,p_trade_name text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid; repeated boolean; reply jsonb; target uuid; wanted text:=nullif(btrim(p_trade_name),'');
begin
 if not has_function_privilege('authenticated',case when p_previous is null then
      'public.request_company(uuid,text,text,text,text)' else 'public.resubmit_company(uuid,uuid,text,text,text,text)' end,'execute')
    or not has_function_privilege('authenticated',case when p_previous is null then
      'private.request_company(uuid,text,text,text,text)' else 'private.company_correction_resubmit(uuid,uuid,text,text,text,text)' end,'execute')
 then raise exception using errcode='42501',message='Operação indisponível';end if;
 perform pg_advisory_xact_lock_shared(78104,0);
 actor:=private.onboarding_actor();
 perform private.hmac_model_lock();
 perform pg_advisory_xact_lock(78103,hashtext(actor::text));
 select exists(select from private.company_registrations where requester_id=actor and request_id=p_request) into repeated;
 if p_previous is null then
   reply:=private.request_company(p_request,p_name,p_address,p_phone,p_cnpj);
 else
   reply:=private.company_correction_resubmit(p_previous,p_request,p_name,p_address,p_phone,p_cnpj);
 end if;
 target:=(reply->>'company_id')::uuid;
 if not repeated then
   update public.companies c set trade_name=wanted
    where c.id=target and exists(select from private.company_registrations r where r.company_id=c.id
       and r.requester_id=actor and r.request_id=p_request and r.state='pending');
   if not found then raise exception 'Operação indisponível';end if;
 elsif exists(select from public.companies where id=target and trade_name is distinct from wanted) then
   raise exception 'Operação indisponível';
 end if;
 return reply;
end$$;
revoke all on function private.register_company_trade_name(uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function private.register_company_trade_name(uuid,uuid,text,text,text,text,text) to authenticated;
grant create on schema private to postgres;
set local role postgres;

-- Leave the existing arities in place for 0.0.42. No change to registry proof inputs.
create function public.request_company(p_request uuid,p_name text,p_address text,p_phone text,p_cnpj text,p_trade_name text)
 returns jsonb language sql security invoker set search_path='' as $$
 select private.register_company_trade_name(null,p_request,p_name,p_address,p_phone,p_cnpj,p_trade_name)
$$;
create function public.resubmit_company(p_previous uuid,p_request uuid,p_name text,p_address text,p_phone text,p_cnpj text,p_trade_name text)
 returns jsonb language sql security invoker strict set search_path='' as $$
 select private.register_company_trade_name(p_previous,p_request,p_name,p_address,p_phone,p_cnpj,p_trade_name)
$$;

-- Only the trade name can be changed. Lock the active manager relationship
-- until commit so revocation and edit are serialized, independent of UI.
create function private.set_company_trade_name(p_company uuid,p_trade_name text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.memberships where user_id=auth.uid() and company_id=p_company
   and role='manager' and state='active' for update;
 if not found or not private.has_role(p_company,'manager') then
   raise exception using errcode='42501',message='Operação indisponível';
 end if;
 -- Match the effective membership gate where moderation is installed.
 if to_regnamespace('moderation') is not null then
   if moderation.chat_allowed(p_company) is not true then
     raise exception using errcode='42501',message='Operação indisponível';
   end if;
 end if;
 update public.companies set trade_name=nullif(btrim(p_trade_name),'') where id=p_company;
 if not found then raise exception 'Operação indisponível';end if;
end$$;
create function public.set_connect_company_trade_name(p_company uuid,p_trade_name text) returns void
 language sql security invoker set search_path='' as $$
 select private.set_company_trade_name(p_company,p_trade_name)
$$;
revoke all on function private.set_company_trade_name(uuid,text),public.request_company(uuid,text,text,text,text,text),
 public.resubmit_company(uuid,uuid,text,text,text,text,text),
 public.set_connect_company_trade_name(uuid,text) from public,anon,authenticated;
grant execute on function private.set_company_trade_name(uuid,text),public.request_company(uuid,text,text,text,text,text),
 public.set_connect_company_trade_name(uuid,text) to authenticated;
do $$begin
 if has_function_privilege('authenticated','public.resubmit_company(uuid,uuid,text,text,text,text)','execute')
 and has_function_privilege('authenticated','private.company_correction_resubmit(uuid,uuid,text,text,text,text)','execute') then
  grant execute on function public.resubmit_company(uuid,uuid,text,text,text,text,text) to authenticated;
 end if;
end$$;

-- Keep the legal name in name for legacy readers. The two directory decoders
-- accept additional fields. Do not change the strict employer response shape.

create or replace function private.membership_directory_search(p_query text,p_after uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;query_key text;begin
 perform private.membership_directory_actor();
 if p_query is null or char_length(btrim(p_query)) not between 2 and 80 or p_query ~ '[\x00-\x1f\x7f]' then raise exception using errcode='P0001',message='Operação indisponível';end if;
 query_key:=private.company_search_key(btrim(p_query));
 if char_length(query_key)<2 then raise exception using errcode='P0001',message='Operação indisponível';end if;
 with candidates as materialized(select c.id company_id,c.name,c.trade_name,c.address,c.phone from public.companies c
   where private.company_active(c.id) and (p_after is null or c.id>p_after) and (strpos(private.company_search_key(c.name),query_key)>0
      or strpos(private.company_search_key(c.trade_name),query_key)>0) order by c.id limit 11),
 page as materialized(select * from candidates order by company_id limit 10)
 select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(p) order by company_id) from page p),'[]'::jsonb),'has_more',(select count(*)>10 from candidates),'next_cursor',case when (select count(*)>10 from candidates) then (select to_jsonb(company_id) from page order by company_id desc limit 1) else null end) into result;
 return result;
end$$;

-- The pre-alpha reader also checks global and per-company moderation.
-- Change exactly one projection, preserving the installed predicates and ACL.
do $directory$
declare
 reader regprocedure:='private.membership_directory_mine(uuid,text)'::regprocedure;
 previous text;
 projection constant text:='m.company_id,c.name,c.address,c.phone,m.role,m.state';
begin
 select pg_get_functiondef(oid) into strict previous from pg_proc
 where oid=reader and proowner=current_user::regrole and prosecdef and provolatile='s'
   and proconfig=array['search_path=""']
   and md5(replace(prosrc,chr(13),''))=case when to_regnamespace('moderation') is null
     then '24e0a217591769ecc62c8afd7583a1bc' else '0bebdb1056e4570d1c3caa3b89c5ef8e' end;
 if cardinality(string_to_array(previous,projection))<>2 then
   raise exception 'Unexpected membership projection';
 end if;
 execute replace(previous,projection,'m.company_id,c.name,c.trade_name,c.address,c.phone,m.role,m.state');
end
$directory$;

create or replace function private.connect_own_staff_employer() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not private.active_actor() then raise exception using errcode='P0001',message='Operação indisponível';end if;
 select jsonb_build_object('state','active','company_id',m.company_id,'name',coalesce(c.trade_name,c.name),'company_available',exists(select 1 from private.company_controls cc where cc.company_id=m.company_id and cc.state='active')) into result
 from public.memberships m join public.companies c on c.id=m.company_id
 where m.user_id=auth.uid() and m.role='staff' and m.state='active';
 return coalesce(result,jsonb_build_object('state','none'));
end$$;

set local role connect_hmac_registration;
revoke create on schema private from postgres;
set local role postgres;
grant connect_hmac_registration to postgres with inherit false,set false;
notify pgrst,'reload schema';
commit;
