-- Only the current JWT subject can learn that its own Connect session ended.
begin;
set local lock_timeout='3s';
select pg_advisory_xact_lock(900001,199);
do $fix$
declare
 fn regprocedure:='account_exit.process(jsonb)'::regprocedure;
 old_acl aclitem[];
 definition text;
 anchor constant text:=' if account_exit.scope(me) is null then';
 guard constant text:=$check$ if exists (select from account_exit.closed where subject=me) then
   raise sqlstate 'PT401' using message='Session ended';
 end if;
$check$;
begin
 select proacl,pg_get_functiondef(oid) into strict old_acl,definition
 from pg_proc where oid=fn and proowner=current_user::regrole and prosecdef
 and md5(replace(prosrc,chr(13),''))='b45b6626c1cb4fc1a271de8d605f5bbc';
 if cardinality(string_to_array(definition,anchor))<>2 then raise exception 'Unknown account gate'; end if;
 execute replace(definition,anchor,guard||anchor);
 if not exists (select from pg_proc where oid=fn and proacl is not distinct from old_acl
    and proowner=current_user::regrole and prosecdef and strpos(prosrc,guard)>0)
 then raise exception 'Unexpected function metadata'; end if;
end $fix$;
commit;
