-- Connect 0.1.0 only. Apply only for the approved public release. No QA window.
-- This script preserves tokens, events, role checks, TTLs and existing memberships.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(900001,286);
do $guard$
begin
 if current_user <> 'postgres' or session_user <> 'postgres'
 or exists(select from pg_auth_members where roleid='membership_link_runtime'::regrole and member=current_user::regrole
           and (inherit_option or set_option or grantor=current_user::regrole))
 or not exists(select from pg_auth_members where roleid='membership_link_runtime'::regrole and member=current_user::regrole and admin_option)
 or not exists(select from pg_roles where rolname='membership_link_runtime'
    and not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolinherit))
 or exists(select from connect_invite_qa.windows where revoked is null)
 or has_schema_privilege(current_user,'private','CREATE')
 or has_schema_privilege('membership_link_runtime','private','CREATE')
 or exists(select from private.membership_secret_links_v1 where consumed_by is null and revoked_at is null and expires_at>now())
 or not (
with pinned as (select key as name,value as digest from jsonb_each_text('{
  "private.accept_membership_secret_link_v1": "74a705b61c2b8c7965b6d2883dc00616",
  "private.issue_membership_secret_link_v1": "65ebebfc193b94981cf6aca7dbd4d504",
  "private.list_membership_secret_links_v1": "0dfe9d741799def9f88890d3347b12d5",
  "private.membership_link_actor_live_v1": "61de782d513ac58b8b636b465bd380e3",
  "private.membership_link_effect_v1": "ecdeaec5681579aa410c71995cf0f5e2",
  "private.membership_link_issuer_live_v1": "12c46c821ee450b75e45998902bffb79",
  "private.membership_link_receipt_v1": "b895efb5a0feea03c36ee1cd3ce36909",
  "private.membership_link_subject_v1": "1da12e5dc84f3d8bd96160e2c518aed3",
  "private.revoke_membership_secret_link_v1": "d046c95ddeec2246c1e785db172c69b1",
  "public.accept_membership_secret_link_v1": "69347756268ac1a1c016880f0933a015",
  "public.issue_membership_secret_link_v1": "4e1d0022ff6e671c05760ab6e44a4f57",
  "public.list_membership_secret_links_v1": "101a60507639b0317b88370e5d618806",
  "public.revoke_membership_secret_link_v1": "fb37d52af539597275b8682aaad063f2"
}'::jsonb)),
f as (select n.nspname||'.'||p.proname as name,md5(replace(p.prosrc,chr(13),'')) digest,p.oid,p.proowner,p.prosecdef,n.nspname as scope,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and (p.proname like '%membership_secret_link%' or p.proname like 'membership_link_%')),
operations as (select * from f where proname like '%membership_secret_link%'),
w as (select value->>'state' as state from private.membership_link_installation_v1 cross join lateral jsonb_each(proof_windows_v1))
select (select count(*) from f)=13 and (select count(*) from f join pinned using(name,digest))=13
 and not exists(select from w where state is distinct from 'closed')
 and (select count(*) from operations where scope='private' and prosecdef and proowner='membership_link_runtime'::regrole)=4
 and (select count(*) from operations where scope='public' and not prosecdef and proowner='postgres'::regrole)=4
 and not exists(select from operations where has_function_privilege('anon',oid,'EXECUTE')
     or has_function_privilege('service_role',oid,'EXECUTE')
     or has_function_privilege('authenticated',oid,'EXECUTE WITH GRANT OPTION')
     or has_function_privilege('authenticated',oid,'EXECUTE') is distinct from false)
 ) then raise exception 'Invite baseline refused';end if;
end $guard$;
grant membership_link_runtime to postgres with inherit false,set true;
set local role membership_link_runtime;
do $policy$
declare changed integer;
begin
 update private.membership_link_policy_v1 set enabled=true where enabled=false and kind in ('staff','patient');
 get diagnostics changed=row_count;
 if changed<>2 or (select count(*) from private.membership_link_policy_v1)<>2 then raise exception 'Unexpected policy';end if;
end $policy$;
grant execute on function private.accept_membership_secret_link_v1(p_invite uuid, p_token text, p_expected_company uuid, p_kind text) to authenticated;
grant execute on function private.issue_membership_secret_link_v1(p_request uuid, p_company uuid, p_kind text, p_token text, p_ttl_seconds integer) to authenticated;
grant execute on function private.list_membership_secret_links_v1(p_company uuid, p_kind text, p_before_issued timestamp with time zone, p_before_id uuid) to authenticated;
grant execute on function private.revoke_membership_secret_link_v1(p_invite uuid, p_company uuid, p_kind text) to authenticated;
set local role postgres;
grant execute on function public.accept_membership_secret_link_v1(p_invite uuid, p_token text, p_expected_company uuid, p_kind text) to authenticated;
grant execute on function public.issue_membership_secret_link_v1(p_request uuid, p_company uuid, p_kind text, p_token text, p_ttl_seconds integer) to authenticated;
grant execute on function public.list_membership_secret_links_v1(p_company uuid, p_kind text, p_before_issued timestamp with time zone, p_before_id uuid) to authenticated;
grant execute on function public.revoke_membership_secret_link_v1(p_invite uuid, p_company uuid, p_kind text) to authenticated;
revoke membership_link_runtime from postgres granted by postgres;
do $verify$
begin
 if exists(select from pg_auth_members where roleid='membership_link_runtime'::regrole and member=current_user::regrole
           and (inherit_option or set_option or grantor=current_user::regrole))
 or (select count(*) from private.membership_link_policy_v1 where enabled=true)<>2
 or (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('private','public') and p.proname like '%membership_secret_link%'
    and has_function_privilege('authenticated',p.oid,'execute')=true
    and not has_function_privilege('anon',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute'))<>8
 then raise exception 'Invite postflight refused'; end if;
end $verify$;
commit;
