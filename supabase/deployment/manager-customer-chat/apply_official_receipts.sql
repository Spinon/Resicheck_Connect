-- Official Connect only. Pin both message removal checks and preserve them across the change.
-- APP-286: a manager servicing the customer is on the receiving side too.
-- Preserve direction, exact IDs, live session, membership, viewport and first read.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(900001,192);
do $preflight$
begin
 if current_user<>'postgres' or session_user<>'postgres'
 or has_schema_privilege('postgres','private','create')
 or not exists(select from pg_namespace where nspname='private' and nspowner='connect_hmac_registration'::regrole)
 or not exists(select from pg_auth_members where roleid='connect_hmac_registration'::regrole
    and member='postgres'::regrole and admin_option)
 or exists(select from pg_auth_members where roleid='connect_hmac_registration'::regrole
    and member='postgres'::regrole and (set_option or inherit_option))
 or not exists(select from pg_proc where oid='private.can_chat(uuid,uuid)'::regprocedure
    and proowner='postgres'::regrole and prosecdef and position($role$private.has_role(p_company,'manager')$role$ in prosrc)>0)
 or (select count(*) from pg_proc p join (values
    ('private.connect_mark_own_messages_received(uuid,uuid,text)'::regprocedure,'fc725da4c0563671a5d96d48ea7d8bae'),
    ('private.connect_mark_own_messages_visualized(uuid,uuid,text,text)'::regprocedure,'cf07d52147f93afded98c1bb9d9dc8e1'),
    ('private.connect_lookup_own_message_status(uuid,uuid,text)'::regprocedure,'85c2913ee5f9e4c040bb04759dc8605f')
   ) expected(id,digest) on p.oid=expected.id
   where p.proowner=current_user::regrole and p.prosecdef and p.proconfig @> array['search_path=""']
    and p.proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
    and md5(replace(p.prosrc,chr(13),''))=expected.digest)<>3
 then raise exception 'Unexpected receipt version or ownership';end if;
end $preflight$;
grant connect_hmac_registration to postgres with inherit false,set true;
set local role connect_hmac_registration;
grant create on schema private to postgres;
set local role postgres;
do $upgrade$
declare
 fn constant regprocedure:='private.connect_mark_own_messages_received(uuid,uuid,text)'::regprocedure;
 src text;original_acl aclitem[];
 old_predicate constant text:=$a$m.sender_role='patient'and private.has_role(p_company,'staff')$a$;
 new_predicate constant text:=$b$m.sender_role='patient'and (private.has_role(p_company,'staff') or private.has_role(p_company,'manager'))$b$;
begin
 select pg_get_functiondef(oid),proacl into strict src,original_acl from pg_proc where oid=fn;
 if cardinality(string_to_array(src,'not private.message_is_removed(m.company_id,m.conversation_id,m.id)'))<>3
 or cardinality(string_to_array(src,old_predicate))<>2 or position('private.can_read_conversation(p_company,p_conversation)' in src)=0
 then raise exception 'Unexpected direction check';end if;
 execute replace(src,old_predicate,new_predicate);
 if not exists(select from pg_proc where oid=fn and proowner=current_user::regrole and prosecdef
   and proacl=original_acl and proconfig @> array['search_path=""']
   and md5(replace(prosrc,chr(13),''))='5664981e54d14bd968545c6d6819d451')
 then raise exception 'Receipt replacement did not match';end if;
end $upgrade$;
set local role connect_hmac_registration;
revoke create on schema private from postgres;
set local role postgres;
grant connect_hmac_registration to postgres with inherit false,set false;
do $post$
begin
 if has_schema_privilege('postgres','private','create') or exists(select from pg_auth_members
   where roleid='connect_hmac_registration'::regrole and member='postgres'::regrole and (set_option or inherit_option))
 then raise exception 'Owner boundary not restored';end if;
end $post$;
commit;
