-- Owner only. Keep protected ledger, memberships, conversation and staff receipt.
begin;
set local lock_timeout='4s';
set local search_path='';
do $$begin
 if current_user<>'postgres' or session_user<>'postgres' then raise exception 'Owner required'; end if;
end$$;
lock table connect_invite_qa.runs,connect_invite_qa.windows in access exclusive mode;
select connect_invite_qa.close_window(id) from connect_invite_qa.windows where revoked is null;
insert into connect_invite_qa.events(run,action) select id,'rollback' from connect_invite_qa.runs;
revoke all on schema connect_invite_qa from authenticated;
revoke all on all functions in schema connect_invite_qa from authenticated;
drop function public.qa286_issue(uuid,uuid,text,text,integer),public.qa286_accept(uuid,text,uuid,text);
drop function connect_invite_qa.exchange(boolean,uuid,text,uuid,text,integer);
drop function connect_invite_qa.close_window(uuid),connect_invite_qa.arm(uuid,uuid,jsonb,integer),
 connect_invite_qa.capture(uuid,uuid,jsonb),connect_invite_qa.live(uuid);
do $$begin
 if exists(select from connect_invite_qa.windows where revoked is null)
    or has_schema_privilege('authenticated','connect_invite_qa','usage')
 then raise exception 'Rollback incomplete'; end if;
end$$;
notify pgrst,'reload schema';
commit;
