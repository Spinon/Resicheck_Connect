-- APP-286 / Connect. Candidate only. One transaction, dormant until owner admission.
begin;
set local search_path='';
set local lock_timeout='3s';
do $pre$
begin
  if current_user <> 'postgres' or session_user <> 'postgres'
    or to_regnamespace('connect_invite_qa') is not null
    or exists(select from pg_proc where pronamespace='public'::regnamespace and proname like 'qa286%')
    or not (select count(*)=2 and bool_and(not enabled) from private.membership_link_policy_v1)
    or exists(select from private.membership_link_installation_v1 m,
         lateral jsonb_each(m.proof_windows_v1) w where w.value->>'state' is distinct from 'closed')
    or exists(select from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)
      and p.proname like '%membership_secret_link%' and
      (has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('anon',p.oid,'EXECUTE')
       or has_function_privilege('service_role',p.oid,'EXECUTE')))
    or exists(select from (values
      ('membership_link_actor_live_v1','61de782d513ac58b8b636b465bd380e3'),
      ('membership_link_issuer_live_v1','12c46c821ee450b75e45998902bffb79'),
      ('active_actor','f96c884eeff0ed9f8cadd6d77ec8942d'),
      ('lock_accounts','3cf1547b8c479857d6abec4a6d5cb9d7'),
      ('company_active','3adbbf77cea97be757fe3b0d292c860f'),
      ('accept_staff_invite','a56614f026a8c0c92226cb6df9b1d153'),
      ('link_patient','81f98eebf2dd43d69ad08b23006ba724')
    ) v(n,h) where not exists(select from pg_proc p where p.pronamespace='private'::regnamespace
      and p.proname=v.n and p.proowner='postgres'::regrole and md5(replace(p.prosrc,chr(13),''))=v.h))
  then raise exception 'Incompatible invitation baseline'; end if;
end$pre$;

create schema connect_invite_qa;
revoke all on schema connect_invite_qa from public,anon,authenticated,service_role;
create table connect_invite_qa.runs(
  id uuid primary key, company uuid unique not null, captured timestamptz not null default clock_timestamp()
);
create table connect_invite_qa.actors(
  run uuid not null references connect_invite_qa.runs, who text not null check(who in ('manager','staff','patient')),
  actor uuid unique not null, mail_hash bytea not null check(octet_length(mail_hash)=32),
  created timestamptz not null, sent timestamptz not null, primary key(run,who)
);
create table connect_invite_qa.windows(
  id uuid primary key, run uuid not null references connect_invite_qa.runs,
  starts timestamptz not null, deadline timestamptz not null, revoked timestamptz,
  check(deadline>starts and deadline<=starts+interval '600 seconds')
);
create unique index one_lease on connect_invite_qa.windows(run) where revoked is null;
create table connect_invite_qa.sessions(
  ticket uuid references connect_invite_qa.windows, actor uuid references connect_invite_qa.actors(actor),
  sid uuid not null, primary key(ticket,actor), unique(ticket,sid)
);
create table connect_invite_qa.links(
  id uuid primary key, ticket uuid not null references connect_invite_qa.windows,
  kind text not null check(kind in ('staff','patient')), sender uuid not null, recipient uuid not null,
  digest bytea not null, issued timestamptz not null, expires timestamptz not null, used timestamptz,
  unique(ticket,kind), check(sender<>recipient and expires>issued)
);
create table connect_invite_qa.events(
  run uuid not null references connect_invite_qa.runs, ticket uuid, action text not null,
  actor uuid, link uuid, happened timestamptz not null default clock_timestamp()
);
do $rls$
declare t text;
begin
  foreach t in array array['runs','actors','windows','sessions','links','events'] loop
    execute format('alter table connect_invite_qa.%I enable row level security',t);
  end loop;
end$rls$;
revoke all on all tables in schema connect_invite_qa from public,anon,authenticated,service_role;

-- Owner only. Three preapproved mailbox hashes, after signup but BEFORE clicking.
-- Company UUID is reserved before the synthetic company is created. Never adopt an existing company.
create function connect_invite_qa.capture(r uuid, c uuid, roster jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if current_user<>'postgres' or session_user<>'postgres' or r=c
     or exists(select from public.companies where id=c)
     or jsonb_array_length(roster) is distinct from 3 then raise exception 'Capture refused'; end if;
  insert into connect_invite_qa.runs(id,company) values(r,c);
  insert into connect_invite_qa.actors
    select r,v.who,u.id,decode(v.digest,'hex'),u.created_at,u.confirmation_sent_at
    from jsonb_to_recordset(roster) v(who text, actor uuid, digest text)
    join auth.users u on u.id=v.actor and sha256(convert_to(lower(u.email),'UTF8'))=decode(v.digest,'hex')
    where u.created_at>clock_timestamp()-interval '30 minutes' and u.confirmation_sent_at>=u.created_at
      and u.confirmation_sent_at<=clock_timestamp() and u.email_confirmed_at is null
      and u.deleted_at is null and u.invited_at is null and u.last_sign_in_at is null
      and not exists(select from public.profiles where id=u.id);
  if (select count(*) from connect_invite_qa.actors where run=r)<>3 then raise exception 'Fresh pending accounts required'; end if;
  insert into connect_invite_qa.events(run,action) values(r,'pending-observed');
end$$;

-- All three members must remain in scope; no authority derives from editable metadata.
create function connect_invite_qa.live(t uuid) returns boolean
language sql volatile security invoker set search_path='' as $$
  select exists(
    select from connect_invite_qa.windows w join connect_invite_qa.runs r on r.id=w.run
    join public.companies c on c.id=r.company join private.company_controls x on x.company_id=c.id
    where w.id=t and w.revoked is null and clock_timestamp()>=w.starts and clock_timestamp()<w.deadline
      and c.name='Connect QA '||r.id::text and c.trade_name is null and x.state='active'
      and x.cnpj is null and x.representation_state='unconfirmed'
      and (select count(*)=2 and bool_and(not enabled) from private.membership_link_policy_v1)
      and not exists(select from private.membership_link_installation_v1 m, lateral jsonb_each(m.proof_windows_v1) p
                     where p.value->>'state' is distinct from 'closed')
      and (select count(*) from connect_invite_qa.actors a
        join connect_invite_qa.sessions b on b.actor=a.actor and b.ticket=t
        join auth.users u on u.id=a.actor and u.created_at=a.created
        join auth.sessions s on s.user_id=a.actor and s.id=b.sid
        join private.accounts k on k.user_id=a.actor
        join private.account_identity i on i.user_id=a.actor
        join private.email_profiles e on e.user_id=a.actor
        where a.run=r.id and u.deleted_at is null and u.invited_at is null
          and sha256(convert_to(lower(u.email),'UTF8'))=a.mail_hash
          and u.confirmation_sent_at=a.sent and u.email_confirmed_at>r.captured
          and s.created_at>=u.email_confirmed_at and s.created_at<=w.starts
          -- GoTrue: confirmation (OTP) and an independent, subsequent password login.
          and exists(select from auth.mfa_amr_claims p
                     where p.session_id=s.id and p.authentication_method='password')
          and exists(select from auth.sessions verified join auth.mfa_amr_claims proof
                     on proof.session_id=verified.id and proof.authentication_method='otp'
                     where verified.user_id=a.actor and verified.id<>s.id
                       and verified.created_at>=u.email_confirmed_at and verified.created_at<=s.created_at)
          and (s.not_after is null or s.not_after>clock_timestamp())
          and (u.banned_until is null or u.banned_until<=clock_timestamp())
          and k.state='active' and i.contact_state='confirmed' and i.identity_state<>'disputed'
          and not exists(select from platform_admin.operators where actor_id=a.actor)
          and not exists(select from private.platform_grants where user_id=a.actor)
          and not exists(select from private.platform_review_grants where reviewer_id=a.actor)
          and not exists(select from membership_admin.grants where actor_id=a.actor)
          and not exists(select from account_exit.principals where id=a.actor and kind<>'human')
          and not exists(select from private.audio_inspectors where user_id=a.actor)
          and not exists(select from private.image_inspectors where user_id=a.actor)
          and not exists(select from connect_image_v2.image_v2_principals where user_id=a.actor)
      )=3
      and exists(select from public.memberships m join connect_invite_qa.actors a on a.actor=m.user_id
        where m.company_id=c.id and a.run=r.id and a.who='manager' and m.role='manager' and m.state='active')
      and not exists(select from public.memberships m left join connect_invite_qa.actors a
        on a.actor=m.user_id and a.run=r.id where (m.company_id=c.id or a.actor is not null)
        and (m.company_id<>c.id or m.state<>'active' or m.role is distinct from a.who))
  )
$$;

create function connect_invite_qa.arm(r uuid,t uuid,pairs jsonb,seconds integer)
returns void language plpgsql security invoker set search_path='' as $$
declare c uuid;
begin
  select company into strict c from connect_invite_qa.runs
    where id=r and captured>clock_timestamp()-interval '1 hour' for update;
  if current_user<>'postgres' or session_user<>'postgres' or seconds is null or seconds not between 1 and 600
     or jsonb_array_length(pairs) is distinct from 3
     or (select count(*) from public.memberships where company_id=c)<>1
     or exists(select from public.conversations where company_id=c)
     or exists(select from private.staff_invitations where company_id=c)
     or exists(select from private.membership_secret_links_v1 where company_id=c)
  then raise exception 'Scope refused'; end if;
  insert into connect_invite_qa.windows(id,run,starts,deadline)
    select t,r,stamp,stamp+make_interval(secs=>seconds) from (select clock_timestamp() stamp) x;
  insert into connect_invite_qa.sessions
    select t,a.actor,v.sid from jsonb_to_recordset(pairs) v(who text,actor uuid,sid uuid)
      join connect_invite_qa.actors a on a.actor=v.actor and a.who=v.who and a.run=r;
  if not connect_invite_qa.live(t) then raise exception 'Scope refused';end if;
  insert into connect_invite_qa.events(run,ticket,action) values(r,t,'armed');
end$$;

create function connect_invite_qa.close_window(t uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare w connect_invite_qa.windows;
begin
  if current_user<>'postgres' or session_user<>'postgres' then raise exception 'Owner required'; end if;
  update connect_invite_qa.windows set revoked=clock_timestamp() where id=t and revoked is null returning * into w;
  if found then
    insert into connect_invite_qa.events(run,ticket,action)
      values(w.run,t,case when w.revoked>=w.deadline then 'expiry-recorded' else 'revoked' end);
  end if;
end$$;

-- Non-exposed bridge, pinned to the caller's server session. Serialize against revocation.
create function connect_invite_qa.exchange(issuing boolean,c uuid,k text,request_id uuid,secret text,ttl integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid(); w connect_invite_qa.windows; l connect_invite_qa.links;
  sender_id uuid; target_id uuid; conversation uuid; result jsonb; stamp timestamptz;
begin
  if current_setting('transaction_isolation')<>'read committed' or me is null or issuing is null
    or c is null or request_id is null or k is null or k not in ('staff','patient')
    or secret is null or secret collate "C"!~'^[0-9a-f]{64}$'
    or not private.membership_link_actor_live_v1()
  then raise exception 'Unavailable'; end if;

  select x.* into strict w from connect_invite_qa.windows x
    join connect_invite_qa.runs r on r.id=x.run and r.company=c
    join connect_invite_qa.sessions s on s.ticket=x.id and s.actor=me
    join connect_invite_qa.actors a on a.actor=me and a.run=x.run
    where s.sid::text=auth.jwt()->>'session_id' and x.revoked is null and x.deadline>clock_timestamp()
      and a.who=case when not issuing then k when k='staff' then 'manager' else 'staff' end
    for update of x;
  perform private.lock_accounts(array(select actor from connect_invite_qa.actors where run=w.run));
  select actor into strict sender_id from connect_invite_qa.actors where run=w.run
    and who=case when k='staff' then 'manager' else 'staff' end;
  select actor into strict target_id from connect_invite_qa.actors where run=w.run and who=k;
  if not connect_invite_qa.live(w.id) or not private.membership_link_issuer_live_v1(c,k,sender_id)
     or not exists(select from private.membership_link_policy_v1 p where p.kind=k and not enabled
        and coalesce(ttl,p.default_ttl_seconds) between p.min_ttl_seconds and p.max_ttl_seconds)
  then raise exception 'Unavailable'; end if;
  if issuing then
    stamp:=clock_timestamp();
    insert into connect_invite_qa.links(id,ticket,kind,sender,recipient,digest,issued,expires)
      values(request_id,w.id,k,me,target_id,sha256(convert_to(secret,'UTF8')),stamp,
             least(w.deadline,stamp+make_interval(secs=>coalesce(ttl,600))))
      on conflict(id) do nothing;
    if found then
      insert into connect_invite_qa.events(run,ticket,action,actor,link)
        values(w.run,w.id,'issued',me,request_id);
    end if;
  end if;
  select * into strict l from connect_invite_qa.links where id=request_id and ticket=w.id
    and kind=k and sender=sender_id and recipient=target_id
    and digest=sha256(convert_to(secret,'UTF8')) and expires>clock_timestamp() for update;
  if issuing then
    result:=jsonb_build_object('inviteId',l.id,'companyId',c,'kind',k,'expiresAt',l.expires,
      'state',case when l.used is null then 'ready' else 'consumed' end);
  else
    if l.used is not null or me<>target_id or exists(select from public.memberships where user_id=me)
    then raise exception 'Unavailable'; end if;
    if k='staff' then
      insert into private.staff_invitations(id,company_id,issuer_id,recipient_id,token_hash,expires_at)
        values(l.id,c,sender_id,me,l.digest,l.expires);
      perform private.accept_staff_invite(l.id,secret);
    else
      conversation:=private.link_patient(c);
    end if;
    update connect_invite_qa.links set used=clock_timestamp() where id=l.id;
    insert into connect_invite_qa.events(run,ticket,action,actor,link)
      values(w.run,w.id,'accepted',me,l.id);
    result:=jsonb_build_object('inviteId',l.id,'companyId',c,'kind',k,'state','active','conversationId',conversation);
  end if;
  if not private.membership_link_actor_live_v1() or not private.membership_link_issuer_live_v1(c,k,sender_id)
    or not connect_invite_qa.live(w.id) or clock_timestamp()>=l.expires
  then raise exception 'Unavailable'; end if;
  return result;
exception when others or query_canceled or assert_failure then
  raise exception using errcode='P0001',message='Operação indisponível';
end$$;

create function public.qa286_issue(p_request uuid,p_company uuid,p_kind text,p_token text,p_ttl_seconds integer default null)
returns jsonb language sql security invoker set search_path='' as $$
  select connect_invite_qa.exchange(true,p_company,p_kind,p_request,p_token,p_ttl_seconds)
$$;
create function public.qa286_accept(p_invite uuid,p_token text,p_expected_company uuid,p_kind text)
returns jsonb language sql security invoker set search_path='' as $$
  select connect_invite_qa.exchange(false,p_expected_company,p_kind,p_invite,p_token,null)
$$;
revoke all on all functions in schema connect_invite_qa from public,anon,authenticated,service_role;
revoke all on function public.qa286_issue(uuid,uuid,text,text,integer), public.qa286_accept(uuid,text,uuid,text)
 from public,anon,authenticated,service_role;
grant usage on schema connect_invite_qa to authenticated;
grant execute on function connect_invite_qa.exchange(boolean,uuid,text,uuid,text,integer),
 public.qa286_issue(uuid,uuid,text,text,integer),public.qa286_accept(uuid,text,uuid,text) to authenticated;
do $check$
begin
 if exists(select from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'qa286%'
        and (p.prosecdef or has_function_privilege('anon',p.oid,'execute')
          or has_function_privilege('service_role',p.oid,'execute')))
    or exists(select from pg_proc p where p.pronamespace='connect_invite_qa'::regnamespace and
     (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute')
       or (p.proname<>'exchange' and has_function_privilege('authenticated',p.oid,'execute'))))
    or exists(select from pg_class x cross join (values ('anon'),('authenticated'),('service_role')) a(role_name)
      where x.relnamespace='connect_invite_qa'::regnamespace and x.relkind='r'
        and (not x.relrowsecurity or has_table_privilege(a.role_name,x.oid,'select,insert,update,delete,truncate')))
 then raise exception 'Unexpected ACL'; end if;
end$check$;
notify pgrst,'reload schema';
commit;
