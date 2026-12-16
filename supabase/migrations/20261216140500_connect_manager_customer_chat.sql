-- APP-286. "staff" on the message wire means the company side, not a grant.
-- Keep auth.uid(), conversation, moderation, removal filters and idempotence.
-- Never change has_role(), grants, customer identity or role assignments.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(900001,192);
do $upgrade$
declare
  item record; fn regprocedure; original text; before_acl aclitem[]; before_owner oid;
  predicate constant text := $p$private.has_role(p_company,'staff')$p$;
  team constant text := $p$(private.has_role(p_company,'staff') or private.has_role(p_company,'manager'))$p$;
begin
  for item in select * from (values
    ('private.can_chat(uuid,uuid)',2,false),
    ('private.membership_directory_inbox_recent(uuid,timestamptz,uuid)',1,false),
    ('private.membership_directory_inbox_search(uuid,text,timestamptz,uuid)',1,false),
    ('private.send_text(uuid,uuid,text,text)',1,false),
    ('private.audio_message_send(uuid,uuid,text,uuid)',1,true),
    ('private.image_message_send(uuid,uuid,text,uuid)',1,true)
  ) as specs(signature,expected,optional) loop
    fn:=to_regprocedure(item.signature);
    if fn is null and item.optional then continue; end if;
    select pg_get_functiondef(oid),proacl,proowner into strict original,before_acl,before_owner
      from pg_proc where oid=fn and prosecdef;
    if position(team in original)>0 then
      if cardinality(string_to_array(original,team))<>item.expected+1 then
        raise exception 'Partial team access contract for %',item.signature;
      end if;
      original:=replace(original,team,predicate);
      if cardinality(string_to_array(original,predicate))<>item.expected+1 then
        raise exception 'Mixed team access contract for %',item.signature;
      end if;
    end if;
    if cardinality(string_to_array(original,predicate))<>item.expected+1 or
       (item.expected=2 and (position('moderation.chat_allowed' in original)=0 or
          position('auth.uid() = p_patient' in original)=0)) or
       (item.expected=1 and position('private.can_read_conversation' in original)=0)
      then raise exception 'Unexpected access contract for %',item.signature; end if;
    if pg_get_functiondef(fn)=replace(original,predicate,team) then continue; end if;
    execute replace(original,predicate,team);
    if not exists(select from pg_proc where oid=fn and proowner=before_owner
       and proacl is not distinct from before_acl and prosecdef) then
      raise exception 'Unexpected permissions for %',item.signature;
    end if;
  end loop;
end $upgrade$;
commit;
