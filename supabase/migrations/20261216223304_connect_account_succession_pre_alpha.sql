-- APP-199. Restricted pre-alpha evaluation. Empty enrollment, no user granted.
begin;
set local lock_timeout='3s';
set local statement_timeout='25s';
select pg_advisory_xact_lock(900001,199);
do $pre$
begin
 if current_user <> 'postgres' or to_regnamespace('account_exit') is not null
 or to_regprocedure('public.connect_account_exit_v1(jsonb)') is not null
 or not exists(select 1 from pg_constraint where conrelid='platform_admin.capabilities'::regclass
     and conname='capabilities_capability_check' and md5(pg_get_constraintdef(oid))='43280d28126598dd6a851ba6607aca70')
 or 2<>(select count(*) from pg_auth_members where roleid in ('platform_admin_runtime'::regrole,'moderation_runtime'::regrole)
     and member='postgres'::regrole and admin_option and not inherit_option and not set_option)
 then raise exception 'Unexpected Connect exit baseline'; end if;
end $pre$;

grant platform_admin_runtime to postgres with inherit false,set true;
set local role platform_admin_runtime;
alter table platform_admin.capabilities drop constraint capabilities_capability_check,
 add constraint capabilities_capability_check CHECK ((capability = ANY (ARRAY['membership.lookup'::text, 'membership.activate'::text, 'membership.revoke'::text, 'membership.change_role'::text, 'membership.audit:read'::text, 'moderation.account.suspend'::text, 'moderation.account.ban'::text, 'moderation.account.revoke'::text, 'moderation.company.suspend'::text, 'moderation.company.ban'::text, 'moderation.company.revoke'::text, 'feedback.review'::text, 'feedback.triage'::text, 'registration.pending.read'::text, 'directory.lookup'::text, 'account.delete'::text])));
create function platform_admin.exit_deadline() returns timestamptz
 language sql security definer set search_path='' as $$select platform_admin.deadline('account.delete')$$;
revoke all on function platform_admin.exit_deadline() from public,anon,authenticated,service_role;
grant execute on function platform_admin.exit_deadline() to postgres;
set local role postgres;
grant platform_admin_runtime to postgres with inherit false,set false;

grant moderation_runtime to postgres with inherit false,set true;
set local role moderation_runtime;
create function moderation.exit_restricted(k text, u uuid) returns boolean
 language sql stable security definer set search_path='' as $$select moderation.restricted(k,u)$$;
revoke all on function moderation.exit_restricted(text,uuid) from public,anon,authenticated,service_role;
grant execute on function moderation.exit_restricted(text,uuid) to postgres;
set local role postgres;
grant moderation_runtime to postgres with inherit false,set false;

create schema account_exit;
revoke all on schema account_exit from public, anon, authenticated, service_role;
-- Only the owner can bind a fresh synthetic Auth identity to a QA cohort.
create table account_exit.cohorts(
 id uuid primary key, company uuid unique not null references public.companies,
 until_at timestamptz not null check(isfinite(until_at))
);
create table account_exit.principals(
  id uuid primary key references public.profiles, cohort uuid not null references account_exit.cohorts,
 kind text not null check(kind in ('human','operator'))
);
create table account_exit.offers(
  id uuid primary key default gen_random_uuid(), company uuid not null references public.companies,
  issuer uuid not null references public.profiles, recipient uuid not null references public.profiles,
  digest bytea, expires timestamptz not null default clock_timestamp()+interval '1 day',
  state text not null default 'pending' check(state in ('pending','accepted','declined','void')),
  check(issuer<>recipient)
);
create unique index succession_pending on account_exit.offers(company,issuer) where state='pending';
create table account_exit.reviews(
  id uuid primary key default gen_random_uuid(), actor uuid not null, subject uuid not null, sid uuid not null,
  reason text, expires timestamptz not null default clock_timestamp()+interval '2 minutes'
);
create table account_exit.events(
  id bigint generated always as identity primary key, actor uuid not null, subject uuid not null,
  action text not null, company uuid, reason text, happened timestamptz not null default clock_timestamp()
);
-- Auth soft deletion is confirmed separately. Never purge audit or conversation records.
create table account_exit.closed(
  subject uuid primary key references public.profiles, requested timestamptz not null default clock_timestamp(),
  auth_completed timestamptz, lease_id uuid, lease_until timestamptz
);
revoke all on all tables in schema account_exit from public,anon,authenticated,service_role;
revoke all on all sequences in schema account_exit from public,anon,authenticated,service_role;
do $secure$
declare t text;
begin
 foreach t in array array['cohorts','principals','offers','reviews','events','closed'] loop
  execute format('alter table account_exit.%I enable row level security', t);
 end loop;
end $secure$;
create function account_exit.safe_subject(u uuid) returns boolean language sql stable set search_path='' as $$
 select not exists(select from private.platform_grants where user_id=u)
 and not exists(select from platform_admin.operators where actor_id=u)
 and not exists(select from private.audio_inspectors where user_id=u)
 and not exists(select from private.image_inspectors where user_id=u)
 and not exists(select from connect_image_v2.image_v2_principals where user_id=u)
 and not exists(select from private.company_registrations where requester_id=u)
 and not exists(select from public.memberships m join account_exit.principals p on p.id=m.user_id
  join account_exit.cohorts c on c.id=p.cohort where m.user_id=u and m.company_id<>c.company)
$$;
create function account_exit.scope(u uuid) returns uuid language sql stable set search_path='' as $$
 select c.id from account_exit.principals p join account_exit.cohorts c on c.id=p.cohort
 join auth.users x on x.id=p.id join private.company_controls b on b.company_id=c.company
 where p.id=u and c.until_at>clock_timestamp() and b.cnpj is null and b.state='active'
 and x.email ~ '^app199-[a-f0-9]{32}@example[.]invalid$' and x.raw_app_meta_data->>'connect_exit_qa'=c.id::text
 and x.email_confirmed_at is not null and x.deleted_at is null and (x.banned_until is null or x.banned_until<=now())
$$;
create function account_exit.human(u uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from account_exit.principals p join private.accounts a on a.user_id=p.id
 join auth.users x on x.id=p.id where p.id=u and p.kind='human' and a.state='active'
 and x.email_confirmed_at is not null and x.deleted_at is null and (x.banned_until is null or x.banned_until<=now()))
 and account_exit.safe_subject(u) and account_exit.scope(u) is not null
 and not exists(select from account_exit.closed where subject=u)
 and not moderation.exit_restricted('account',u)
$$;
-- Revocation followed by readmission must not revive an old offer.
create function account_exit.invalidate() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.state='active' and old.role in ('staff','manager') then
   update account_exit.offers set state='void' where company=old.company_id and state='pending'
     and ((old.role='manager' and issuer=old.user_id) or (old.role='staff' and recipient=old.user_id));
 end if;
 return null;
end $$;
create trigger exit_membership_change after update of state,role,user_id,company_id or delete on public.memberships
 for each row execute function account_exit.invalidate();
create function account_exit.prevent_restore() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.state<>'revoked' and exists(select from account_exit.closed where subject=new.user_id)
 then raise exception 'Account closed'; end if;
 return new;
end $$;
create trigger exit_no_membership before insert or update on public.memberships for each row execute function account_exit.prevent_restore();
create trigger exit_no_reactivation before update on private.accounts for each row when(new.state='active') execute function account_exit.prevent_restore();

create function account_exit.process(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); v_session uuid:=(auth.jwt()->>'session_id')::uuid;
 op text:=p->>'action'; dest uuid:=coalesce((p->>'target')::uuid,me); co uuid:=(p->>'company')::uuid;
 who uuid; fresh boolean; second boolean; operator_ok boolean; is_person boolean; token text;
 offer account_exit.offers; receipt account_exit.reviews; answer jsonb;
begin
 if me is null or v_session is null or op is null or octet_length(p::text)>2048 then raise exception 'Unavailable'; end if;
 if account_exit.scope(me) is null then
   if op='menu' then return '{"self":false,"admin":false}'; end if;
   raise exception 'Unavailable';
 end if;
 if op in ('accept','decline','withdraw') then
   select * into strict offer from account_exit.offers where id=(p->>'id')::uuid
     and (case when op='withdraw' then issuer=me else recipient=me end);
   dest:=offer.recipient; co:=offer.company; who:=offer.issuer;
 end if;
 if op='confirm' then
   select * into strict receipt from account_exit.reviews where id=(p->>'review')::uuid and actor=me and sid=v_session;
   dest:=receipt.subject;
 end if;
 -- Same ordered account locks as Connect; membership and company rows rechecked below.
 perform private.lock_accounts(array[me,dest,coalesce(who,me)]);
 if account_exit.scope(me) is null or account_exit.scope(dest) is distinct from account_exit.scope(me)
   or (who is not null and account_exit.scope(who) is distinct from account_exit.scope(me))
   or (co is not null and not exists(select from account_exit.cohorts where company=co and id=account_exit.scope(me)))
   then raise exception 'Unavailable';end if;
 select s.created_at>clock_timestamp()-interval '5 minutes'
    and exists(select from auth.mfa_amr_claims m where m.session_id=s.id and m.authentication_method='password'),
   coalesce(s.aal::text='aal2' and auth.jwt()->>'aal'='aal2',false)
 into strict fresh,second from auth.sessions s join auth.users u on u.id=s.user_id
 where s.id=v_session and s.user_id=me and (s.not_after is null or s.not_after>clock_timestamp())
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) and u.email_confirmed_at is not null;
 if op='menu' and not private.active_actor() then return '{"self":false,"admin":false}'; end if;
 if not private.active_actor() or moderation.exit_restricted('account',me) then raise exception 'Unavailable'; end if;
 is_person:=account_exit.human(me);
 operator_ok:=false;
 if second and exists(select from account_exit.principals where id=me and kind='operator' for share)
    and exists(select from private.platform_grants where user_id=me and grant_name='users:metadata:read' for share)
    and exists(select from auth.mfa_factors where user_id=me and status='verified' and factor_type='totp')
    and (auth.jwt()->'amr' @> '[{"method":"totp"}]'::jsonb) then
    operator_ok:=coalesce(platform_admin.exit_deadline()>clock_timestamp(),false);
 end if;
 if op='menu' then return jsonb_build_object('self',is_person,'admin',operator_ok);end if;
 if op='lookup' and operator_ok and length(trim(p->>'name')) between 3 and 120 then
   select coalesce(jsonb_agg(t),'[]') into answer from (
     select id,display_name as name from public.profiles where account_exit.scope(id)=account_exit.scope(me) and account_exit.human(id)
       and lower(display_name)=lower(trim(p->>'name')) order by id limit 2
   ) t;
   return jsonb_build_object('matches',answer);
 end if;
 if op in ('review','confirm') then
   if dest<>me and not operator_ok then raise exception 'Unavailable'; end if;
   if not fresh or (not second and exists(select from auth.mfa_factors where user_id=me and status='verified'))
     then return '{"error":"reauth"}';end if;
   perform from account_exit.principals where id=dest for update;
   if not account_exit.human(dest) then raise exception 'Unavailable';end if;
   perform from public.memberships where user_id=dest order by company_id,role for update;
   if exists(select from public.memberships where user_id=dest and role='manager' and state<>'revoked')
     then return '{"error":"transfer"}';end if;
   -- An accepted transfer is not sufficient if that company has since lost its manager.
   perform from public.memberships where role='manager' and company_id in
     (select company from account_exit.offers where issuer=dest and state='accepted') order by company_id,user_id for update;
   if exists(select from account_exit.offers o where issuer=dest and state='accepted'
      and not exists(select from public.memberships m where m.company_id=o.company and m.role='manager'
        and m.state='active' and m.user_id<>dest and account_exit.human(m.user_id)))
     then return '{"error":"transfer"}';end if;
   if exists(select from private.company_registrations where requester_id=dest and state='pending')
     then return '{"error":"request"}';end if;
   if op='review' then
     if dest<>me and coalesce(length(trim(p->>'reason')),0) not between 8 and 300 then return '{"error":"reason"}';end if;
     delete from account_exit.reviews where actor=me and sid=v_session;
     insert into account_exit.reviews(actor,subject,sid,reason)
       values(me,dest,v_session,case when dest<>me then trim(p->>'reason') end) returning * into receipt;
     return jsonb_build_object('review',receipt.id,'name',(select display_name from public.profiles where id=dest));
   end if;
   delete from account_exit.reviews where id=receipt.id and expires>clock_timestamp();
   if not found or p->>'phrase' is distinct from (case when me=dest then 'EXCLUIR MINHA CONTA' else 'EXCLUIR CONTA' end)
     then raise exception 'Unavailable';end if;
   update public.memberships set state='revoked' where user_id=dest and state<>'revoked';
   update private.membership_secret_links_v1 set revoked_at=clock_timestamp() where issuer_id=dest and consumed_by is null and revoked_at is null;
   update private.staff_invitations set revoked=true where (recipient_id=dest or issuer_id=dest) and consumed_by is null;
   update account_exit.offers set state='void' where state='pending' and dest in (issuer,recipient);
   update private.accounts set state='suspended' where user_id=dest;
   update public.profiles set display_name='Conta excluída' where id=dest;
   insert into account_exit.closed(subject) values(dest);
   insert into account_exit.events(actor,subject,action,reason)
     values(me,dest,case when me=dest then 'self-delete' else 'admin-delete' end,receipt.reason);
   return '{"state":"closing"}';
 end if;
 if not is_person then raise exception 'Unavailable';end if;
 if op='list' then
   return jsonb_build_object(
    'companies',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'offer',o.id,'to',r.display_name))
        from public.memberships m join public.companies c on c.id=m.company_id
        left join account_exit.offers o on o.company=c.id and o.issuer=me and o.state='pending' and o.expires>clock_timestamp()
        left join public.profiles r on r.id=o.recipient where m.user_id=me and m.role='manager' and m.state='active'),'[]'),
    'received',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',c.name,'from',r.display_name))
       from account_exit.offers o join public.companies c on c.id=o.company join public.profiles r on r.id=o.issuer
       where o.recipient=me and o.state='pending' and o.digest is null and o.expires>clock_timestamp()),'[]'));
 end if;
 if op='link' then
   select * into strict offer from account_exit.offers where recipient=me and state='pending' and expires>clock_timestamp()
     and digest=sha256(convert_to(p->>'token','UTF8'));
   return jsonb_build_object('id',offer.id,'name',(select name from public.companies where id=offer.company),
      'from',(select display_name from public.profiles where id=offer.issuer));
 end if;
 if op='withdraw' then
   update account_exit.offers set state='void' where id=offer.id and state='pending';
   return '{"state":"void"}';
 end if;
 if op not in ('accept','decline','people','offer') then raise exception 'Unavailable';end if;
 who:=coalesce(who,me);
 perform from private.company_controls where company_id=co and state='active' for share;
 if not found or moderation.exit_restricted('company',co) or not account_exit.human(who) or not exists(select from public.memberships where user_id=who
    and company_id=co and role='manager' and state='active' for update) then raise exception 'Unavailable';end if;
 if op='people' then
   return jsonb_build_object('people',coalesce((select jsonb_agg(t) from (
     select r.id,r.display_name as name from public.memberships m join public.profiles r on r.id=m.user_id
      where m.company_id=co and m.role='staff' and m.state='active' and m.user_id<>me and account_exit.scope(m.user_id)=account_exit.scope(me) and account_exit.human(m.user_id)
      and not exists(select from public.memberships x where x.company_id=co and x.user_id=m.user_id and x.role='manager' and x.state<>'revoked')
      and strpos(lower(r.display_name),lower(coalesce(p->>'name','')))>0 order by r.display_name,r.id limit 50) t),'[]'));
 end if;
 if who=dest or not account_exit.human(dest) or not exists(select from public.memberships where user_id=dest
   and company_id=co and role='staff' and state='active' for update)
   or exists(select from public.memberships where company_id=co and user_id=dest and role='manager' and state<>'revoked')
   then raise exception 'Unavailable';end if;
 if op='offer' then
   if not fresh or (not second and exists(select from auth.mfa_factors where user_id=me and status='verified'))
     then return '{"error":"reauth"}';end if;
   if p->>'method'='link' then token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
   elsif p->>'method' is distinct from 'list' then raise exception 'Unavailable';end if;
   update account_exit.offers set state='void' where company=co and issuer=me and state='pending' and expires<=clock_timestamp();
   insert into account_exit.offers(company,issuer,recipient,digest) values(co,me,dest,sha256(convert_to(token,'UTF8'))) returning * into offer;
   insert into account_exit.events(actor,subject,company,action) values(me,dest,co,'offered');
   return jsonb_build_object('state','offered','token',token);
 end if;
 update account_exit.offers set state=case when op='decline' then 'declined' else 'accepted' end
   where id=offer.id and state='pending' and expires>clock_timestamp()
   and (digest is null or digest=sha256(convert_to(p->>'token','UTF8')));
 if not found then raise exception 'Unavailable'; end if;
 if op='accept' then
   if not fresh or (not second and exists(select from auth.mfa_factors where user_id=me and status='verified'))
      then raise exception 'Reauthentication required'; end if;
   update public.memberships set state='revoked' where user_id=dest and company_id=co and role='staff' and state='active';
   update public.memberships set state='revoked' where user_id=who and company_id=co and role='manager' and state='active';
   if not found then raise exception 'Unavailable';end if;
   insert into public.memberships(company_id,user_id,role,state) values(co,dest,'manager','active')
      on conflict(company_id,user_id,role) do update set state='active' where public.memberships.state='revoked';
   if not found then raise exception 'Unavailable';end if;
   update private.membership_secret_links_v1 set revoked_at=clock_timestamp()
      where company_id=co and issuer_id=who and consumed_by is null and revoked_at is null;
 end if;
 insert into account_exit.events(actor,subject,company,action) values(me,who,co,op);
 return jsonb_build_object('state',op);
exception when no_data_found or too_many_rows then raise exception 'Unavailable';
end $$;

-- Pull model. No user-supplied subject, and no public grants on this routine.
create function account_exit.dispatch(run_id uuid, ack uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job account_exit.closed; ticket uuid:=gen_random_uuid();
begin
 if ack is not null then
   update account_exit.closed j set auth_completed=clock_timestamp(),lease_id=null,lease_until=null
   from account_exit.principals p,auth.users u,private.accounts a
   where j.subject=p.id and p.cohort=run_id and p.kind='human' and u.id=j.subject and u.deleted_at is not null
     and a.user_id=j.subject and a.state='suspended' and j.lease_id=ack and j.auth_completed is null
     and account_exit.safe_subject(j.subject)
     and not exists(select from public.memberships where user_id=j.subject and state<>'revoked')
   returning j.* into strict job;
   insert into account_exit.events(actor,subject,action) select actor,subject,'auth-completed'
    from account_exit.events where subject=job.subject and action in ('self-delete','admin-delete') order by id desc limit 1;
   return '{"state":"completed"}';
 end if;
 select j.* into job from account_exit.closed j join account_exit.principals p on p.id=j.subject
 join private.accounts a on a.user_id=j.subject join auth.users x on x.id=j.subject
 where p.cohort=run_id and p.kind='human' and a.state='suspended' and j.auth_completed is null
   and (j.lease_until is null or j.lease_until<clock_timestamp()) and account_exit.safe_subject(j.subject)
   and (x.deleted_at is not null or account_exit.scope(j.subject)=run_id)
   and exists(select from account_exit.events e where e.subject=j.subject and e.action in ('self-delete','admin-delete'))
   and not exists(select from public.memberships where user_id=j.subject and state<>'revoked')
 order by j.requested for update of j skip locked limit 1;
 if not found then return '{"state":"empty"}'; end if;
 update account_exit.closed set lease_id=ticket,lease_until=clock_timestamp()+interval '2 minutes'
   where subject=job.subject;
 return jsonb_build_object('state','claimed','subject',job.subject,'ticket',ticket,
   'completed',exists(select from auth.users where id=job.subject and deleted_at is not null));
exception when no_data_found or too_many_rows then raise exception 'Unavailable';
end $$;

revoke all on all functions in schema account_exit from public,anon,authenticated,service_role;
grant usage on schema account_exit to authenticated,service_role;
grant execute on function account_exit.process(jsonb) to authenticated;
grant execute on function account_exit.dispatch(uuid,uuid) to service_role;
create function public.connect_account_exit_v1(p jsonb) returns jsonb language sql security invoker
 set search_path='' as $$select account_exit.process(p)$$;
create function public.connect_account_exit_dispatch_v1(run_id uuid, ack uuid default null) returns jsonb
 language sql security invoker set search_path='' as $$select account_exit.dispatch(run_id,ack)$$;
revoke all on function public.connect_account_exit_v1(jsonb),public.connect_account_exit_dispatch_v1(uuid,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.connect_account_exit_v1(jsonb) to authenticated;
grant execute on function public.connect_account_exit_dispatch_v1(uuid,uuid) to service_role;

do $guard$
begin
 if has_function_privilege('authenticated','public.connect_account_exit_dispatch_v1(uuid,uuid)','execute')
   or has_function_privilege('anon','public.connect_account_exit_v1(jsonb)','execute')
   or has_table_privilege('authenticated','account_exit.offers','select')
   or exists(select from pg_auth_members where roleid in ('platform_admin_runtime'::regrole,'moderation_runtime'::regrole)
     and member='postgres'::regrole and (inherit_option or set_option))
 then raise exception 'Unexpected exit privileges';end if;
end $guard$;
notify pgrst,'reload schema';
commit;
