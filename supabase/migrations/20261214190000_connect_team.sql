-- APP-050 / APP-282. Same transaction-local owner procedure as APP-285.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='20s';
select pg_advisory_xact_lock(900001,192);
do $$begin
 if current_user<>'postgres' or has_schema_privilege('postgres','private','create')
    or not exists(select from pg_auth_members where roleid='connect_hmac_registration'::regrole
       and member='postgres'::regrole and admin_option and not set_option and not inherit_option)
    or not exists(select from pg_namespace where nspname='private' and nspowner='connect_hmac_registration'::regrole)
    or (select count(*) from pg_proc p join (values
        ('private.team_summary_for_inbox_page(uuid,jsonb)'::regprocedure,'077a907add0ef6e3f266deb2688a02dc'),
        ('private.can_chat(uuid,uuid)'::regprocedure,'02345dbce37b4d79b26117046d66a1d4')
       ) expected(id,digest) on p.oid=expected.id
       where p.proowner=current_user::regrole and md5(replace(p.prosrc,chr(13),''))=expected.digest)<>2
 then raise exception 'Unexpected Connect release or ownership'; end if;
end$$;
grant connect_hmac_registration to postgres with inherit false,set true;
set local role connect_hmac_registration;
grant create on schema private to postgres;
set local role postgres;

-- Staff may see other customers, never their own customer conversation.
create or replace function private.can_chat(p_company uuid,p_patient uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select moderation.chat_allowed(p_company) and
    case when auth.uid() = p_patient then
      private.has_role(p_company,'patient') and not private.has_role(p_company,'staff')
    else private.has_role(p_company,'staff') end
$$;

-- Same response envelope for existing inbox clients. Each visible human reply
-- counts once, irrespective of media. A tie is explicit, never an assignment.
create or replace function private.team_summary_for_inbox_page(p_company uuid, p_page jsonb)
returns jsonb language sql stable set search_path='' as $$
 with page as materialized (
   select item,ord,(item->>'conversation_id')::uuid as cid
   from jsonb_array_elements(p_page->'items') with ordinality as listed(item,ord)
   where (item->>'company_id')::uuid=p_company
 ), totals as (
   select m.conversation_id cid,m.sender_id,count(*) sent,max(m.sequence) latest
   from page join public.messages m on m.company_id=p_company and m.conversation_id=page.cid
   where m.sender_role='staff' and m.kind in ('text','audio','image')
     and not exists(select 1 from private.message_removals_all r where r.message_id=m.id)
     and not exists(select 1 from private.message_removals_self r where r.message_id=m.id and r.user_id=(select auth.uid()))
   group by m.conversation_id,m.sender_id
 ), ranked as (
   select t.*,coalesce(nullif(trim(p.display_name),''),'Equipe') as label,
     max(sent) over w as high,max(latest) over w as last_seq
   from totals t left join public.profiles p on p.id=t.sender_id
   window w as (partition by cid)
 ), summary as (
   select cid,jsonb_build_object(
     'last',max(label) filter(where latest=last_seq),'count',max(sent),
     'principal',case when count(*) filter(where sent=high)=1 then max(label) filter(where sent=high) end,
     'leaders',(array_agg(label order by label collate "C",sender_id) filter(where sent=high))[1:3],
     'tied',count(*) filter(where sent=high)
   ) as info from ranked group by cid
 )
 select jsonb_set(p_page,'{items}',coalesce(jsonb_agg(item ||
    case when info is null then jsonb_build_object('staff_no_reply',true)
    else jsonb_build_object('staff_summary',info) end order by ord),'[]'::jsonb))
 from page left join summary using(cid)
$$;

-- A direct message has no patient, case or public channel. Only the two active
-- participants can read it. No service key, publication or client table grants.
create table private.team_direct_messages(
  seq bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  sender uuid not null references public.profiles(id),
  recipient uuid not null references public.profiles(id),
  client_id uuid not null,
  body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]'
    and body !~ '[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]'),
  sent_at timestamptz not null default clock_timestamp(),
  check(sender<>recipient),
  unique(company_id,sender,client_id)
);
alter table private.team_direct_messages enable row level security;
revoke all on private.team_direct_messages from public,anon,authenticated,service_role;
revoke all on sequence private.team_direct_messages_seq_seq from public,anon,authenticated,service_role;
create index team_direct_pair on private.team_direct_messages
 (company_id,least(sender,recipient),greatest(sender,recipient),seq desc);

create function public.connect_team_v1(p_company uuid,p_action text,p_peer uuid,p_cursor text,
 p_client uuid,p_body text,p_conversation uuid,p_ids text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); result jsonb; contact text; before_seq bigint;
 saved private.team_direct_messages; requested uuid[];
begin
 if p_company is null or not coalesce(private.active_actor() and private.company_active(p_company)
    and moderation.chat_allowed(p_company),false) then raise insufficient_privilege; end if;
 if p_action='authors' then
   if p_conversation is null or p_ids is null or length(p_ids)>3699 or p_peer is not null
      or p_client is not null or p_cursor is not null or p_body is not null
      or not coalesce(private.can_read_conversation(p_company,p_conversation),false)
      then raise insufficient_privilege; end if;
   requested:=string_to_array(p_ids,',')::uuid[];
   if cardinality(requested) not between 1 and 100 then raise insufficient_privilege;end if;
   select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',p.display_name)),'[]'::jsonb) into result
    from public.messages m join public.profiles p on p.id=m.sender_id
    where m.company_id=p_company and m.conversation_id=p_conversation and m.id=any(requested)
     and m.sender_role='staff' and m.kind in ('text','audio','image')
     and not exists(select 1 from private.message_removals_all r where r.message_id=m.id)
     and not exists(select 1 from private.message_removals_self r where r.message_id=m.id and r.user_id=actor);
   return jsonb_build_object('company',p_company,'conversation',p_conversation,'items',result);
 end if;
 if p_conversation is not null or p_ids is not null or not coalesce(
   private.has_role(p_company,'staff') or private.has_role(p_company,'manager'),false)
   then raise insufficient_privilege; end if;
 if p_action='people' and p_peer is null and p_client is null and p_body is null then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]'::jsonb) into result from (
      select m.user_id id,p.display_name as name,bool_or(m.role='manager') manager
      from public.memberships m join public.profiles p on p.id=m.user_id
       join private.accounts a on a.user_id=m.user_id and a.state='active'
      where m.company_id=p_company and m.role in ('staff','manager') and m.state='active'
        and m.user_id<>actor and (p_cursor is null or m.user_id>p_cursor::uuid)
      group by m.user_id,p.display_name order by m.user_id limit 40
    ) t;
    return jsonb_build_object('company',p_company,'items',result);
 end if;
 if p_peer is null or p_peer=actor then raise insufficient_privilege; end if;
 if p_action='send' and p_client is not null and p_cursor is null and p_body is not null then
   -- Lock the membership rows in the same order in both directions.
   perform 1 from public.memberships where company_id=p_company and user_id in (actor,p_peer)
     and role in ('manager','staff') order by user_id,role for share;
   if not coalesce(private.has_role(p_company,'staff') or private.has_role(p_company,'manager'),false) then raise insufficient_privilege; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_company::text||least(actor,p_peer)::text||greatest(actor,p_peer)::text,0));
 elsif p_action='read' and p_body is null and p_client is null then
   before_seq:=p_cursor::bigint;
 else raise insufficient_privilege; end if;
 select p.display_name into strict contact from public.profiles p join private.accounts a on a.user_id=p.id
 where p.id=p_peer and a.state='active'
   and exists(select 1 from public.memberships m where m.user_id=p_peer and m.company_id=p_company
     and m.role in ('staff','manager') and m.state='active');
 if p_action='send' then
   insert into private.team_direct_messages(company_id,sender,recipient,client_id,body)
   values(p_company,actor,p_peer,p_client,p_body) on conflict(company_id,sender,client_id) do nothing;
   select * into strict saved from private.team_direct_messages
   where company_id=p_company and sender=actor and client_id=p_client;
   if saved.recipient<>p_peer or saved.body<>p_body then raise insufficient_privilege;end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('seq',t.seq::text,'mine',t.sender=actor,
    'body',t.body,'at',t.sent_at) order by t.seq),'[]'::jsonb) into result
 from (select * from private.team_direct_messages
  where company_id=p_company and least(sender,recipient)=least(actor,p_peer)
   and greatest(sender,recipient)=greatest(actor,p_peer) and (before_seq is null or seq<before_seq)
  order by seq desc limit 6) t;
 return jsonb_build_object('company',p_company,'peer',p_peer,'name',contact,'items',result);
exception when others then raise exception using errcode='42501',message='Conversa indisponível';
end
$$;
revoke all on function public.connect_team_v1(uuid,text,uuid,text,uuid,text,uuid,text) from public,anon,service_role;
grant execute on function public.connect_team_v1(uuid,text,uuid,text,uuid,text,uuid,text) to authenticated;
set local role connect_hmac_registration;
revoke create on schema private from postgres;
set local role postgres;
grant connect_hmac_registration to postgres with inherit false,set false;
notify pgrst,'reload schema';
commit;
