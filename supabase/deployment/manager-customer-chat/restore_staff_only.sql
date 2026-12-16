-- APP-286. Compensating migration only after the manager upgrade.
-- Reverts only the six exact function bodies. No data or ledger edits.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(900001,192);
-- Same split owner transaction as 20261214035509. Only the reviewed six
-- routines are eligible. Reject unknown definitions before the owner step.
do $preflight$
declare matched int; unchanged int;
begin
  if current_user <> 'postgres' or has_schema_privilege('postgres','private','create')
    or not exists(select from pg_namespace where nspname='private' and nspowner='connect_hmac_registration'::regrole)
    or not exists(select from pg_auth_members where roleid='connect_hmac_registration'::regrole
       and member='postgres'::regrole and admin_option)
    or exists(select from pg_auth_members where roleid='connect_hmac_registration'::regrole
       and member='postgres'::regrole and (set_option or inherit_option))
    then raise exception 'Unexpected Connect owner profile'; end if;
  select count(*), count(*) filter(where md5(replace(p.prosrc,chr(13),''))=expected.before_hash)
    into matched,unchanged
  from pg_proc p join (values
    ('private.can_chat(uuid,uuid)'::regprocedure,'defd7300bf3d06abf849e05970e00de2','776bf64407d15bef98c01cb0afeafa97'),
    ('private.membership_directory_inbox_recent(uuid,timestamptz,uuid)'::regprocedure,'c338a69dbcb66fffb9062b409e3ff5ab','8846b6df3e1f30da16255e83306db1ea'),
    ('private.membership_directory_inbox_search(uuid,text,timestamptz,uuid)'::regprocedure,'b3c87400341bf15ab2ffc902fb901945','1aa39eb9e4879f7a2cb2da774b382588'),
    ('private.send_text(uuid,uuid,text,text)'::regprocedure,'00039032d85a855110478d30e469613e','6be48a0107a0c648a78c9bee40474c33'),
    ('private.audio_message_send(uuid,uuid,text,uuid)'::regprocedure,'7ebc562201a48bd9f2fc44694357f0f4','0395705dcfce900a8f3c848907a6d7b1'),
    ('private.image_message_send(uuid,uuid,text,uuid)'::regprocedure,'8f17cb9c3a255263e2d5bd60beb6f041','e4a58432e8bee2dec4d3f55423e1bf55')
  ) expected(id,before_hash,after_hash) on p.oid=expected.id
  where p.proowner=current_user::regrole and p.prosecdef
    and md5(replace(p.prosrc,chr(13),'')) in (expected.before_hash,expected.after_hash);
  if matched<>6 or unchanged<>0 then raise exception 'Unexpected Connect chat revision'; end if;
end $preflight$;
grant connect_hmac_registration to postgres with inherit false,set true;
set local role connect_hmac_registration;
grant create on schema private to postgres;
set local role postgres;

do $downgrade$
declare
  item record; fn regprocedure; original text; before_acl aclitem[]; before_owner oid;
  predicate constant text := $p$private.has_role(p_company,'staff')$p$;
  team constant text := $p$(private.has_role(p_company,'staff') or private.has_role(p_company,'manager'))$p$;
begin
  for item in select * from (values
    ('private.can_chat(uuid,uuid)',2),
    ('private.membership_directory_inbox_recent(uuid,timestamptz,uuid)',1),
    ('private.membership_directory_inbox_search(uuid,text,timestamptz,uuid)',1),
    ('private.send_text(uuid,uuid,text,text)',1),
    ('private.audio_message_send(uuid,uuid,text,uuid)',1),
    ('private.image_message_send(uuid,uuid,text,uuid)',1)
  ) as specs(signature,expected) loop
    fn:=to_regprocedure(item.signature);
    select pg_get_functiondef(oid),proacl,proowner into strict original,before_acl,before_owner
      from pg_proc where oid=fn and prosecdef;
    if cardinality(string_to_array(original,team)) <> item.expected+1 then
      raise exception 'Unexpected manager scope for %',item.signature;
    end if;
    execute replace(original,team,predicate);
    if not exists(select from pg_proc where oid=fn and proowner=before_owner
       and proacl is not distinct from before_acl and prosecdef) then
      raise exception 'Unexpected permissions for %',item.signature;
    end if;
  end loop;
end $downgrade$;
set local role connect_hmac_registration;
revoke create on schema private from postgres;
set local role postgres;
grant connect_hmac_registration to postgres with inherit false,set false;
do $restore$
begin
  if has_schema_privilege('postgres','private','create') or exists (
    select from pg_auth_members where roleid='connect_hmac_registration'::regrole
      and member='postgres'::regrole and (set_option or inherit_option)
  ) then raise exception 'Unexpected owner privileges after migration'; end if;
end $restore$;
do $verify$
begin
  if 6 <> (select count(*) from pg_proc p join (values
    ('private.can_chat(uuid,uuid)'::regprocedure,'defd7300bf3d06abf849e05970e00de2','776bf64407d15bef98c01cb0afeafa97'),
    ('private.membership_directory_inbox_recent(uuid,timestamptz,uuid)'::regprocedure,'c338a69dbcb66fffb9062b409e3ff5ab','8846b6df3e1f30da16255e83306db1ea'),
    ('private.membership_directory_inbox_search(uuid,text,timestamptz,uuid)'::regprocedure,'b3c87400341bf15ab2ffc902fb901945','1aa39eb9e4879f7a2cb2da774b382588'),
    ('private.send_text(uuid,uuid,text,text)'::regprocedure,'00039032d85a855110478d30e469613e','6be48a0107a0c648a78c9bee40474c33'),
    ('private.audio_message_send(uuid,uuid,text,uuid)'::regprocedure,'7ebc562201a48bd9f2fc44694357f0f4','0395705dcfce900a8f3c848907a6d7b1'),
    ('private.image_message_send(uuid,uuid,text,uuid)'::regprocedure,'8f17cb9c3a255263e2d5bd60beb6f041','e4a58432e8bee2dec4d3f55423e1bf55')
  ) expected(id,before_hash,after_hash) on p.oid=expected.id
    where p.proowner=current_user::regrole and p.prosecdef
      and md5(replace(p.prosrc,chr(13),''))=expected.before_hash)
  then raise exception 'Restoration incomplete'; end if;
end $verify$;
commit;
