-- Disposable, disconnected QA only. No migration and no change to v1 ACLs or switches.
-- The harness supplies the exact roster in the opening transaction and pins all v1 bodies.
do $$begin
  if exists(select from pg_proc where pronamespace='qa286'::regnamespace)
    or exists(select from pg_class where relnamespace='qa286'::regnamespace)
    or has_schema_privilege('authenticated','qa286','usage')
    or has_schema_privilege('anon','qa286','usage')
  then raise exception 'Empty lab schema required'; end if;
end$$;
revoke all on schema qa286 from public, anon, authenticated;
grant usage on schema qa286 to membership_link_runtime;
create table qa286.receipt (
  singleton boolean primary key default true check(singleton),
  proof uuid unique not null, company uuid not null,
  started timestamptz not null, deadline timestamptz not null,
  closed timestamptz, check(deadline > started and deadline <= started + interval '600 seconds')
);
create table qa286.actors (
  who text primary key check(who in ('manager','staff','patient')),
  actor uuid unique not null, sid uuid unique not null, created timestamptz not null
);
revoke all on all tables in schema qa286 from public,anon,authenticated,membership_link_runtime;

-- The lab has exactly three fresh people. Do not admit a copied production dataset.
create function qa286.ready() returns boolean language sql volatile security definer set search_path='' as $$
  select (select count(*) from auth.users)=3
    and (select count(*) from qa286.actors a
      join auth.users u on u.id=a.actor and u.created_at=a.created
      join auth.sessions s on s.user_id=a.actor and s.id=a.sid
      join private.accounts x on x.user_id=a.actor
      join private.account_identity i on i.user_id=a.actor
      join private.email_profiles e on e.user_id=a.actor
      join public.profiles p on p.id=a.actor
      where u.email=case a.who when 'manager' then 'gestor@example.invalid'
            when 'staff' then 'ana@example.invalid' else 'cliente@example.invalid' end
        and u.email_confirmed_at is not null and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=clock_timestamp())
        and (s.not_after is null or s.not_after>clock_timestamp())
        and x.state='active' and i.contact_state='confirmed'
        and i.identity_state is distinct from 'disputed')=3
    and exists (select from qa286.receipt r
      join public.companies c on c.id=r.company
      join private.company_controls t on t.company_id=r.company
      join public.memberships m on m.company_id=r.company
      join qa286.actors a on a.actor=m.user_id and a.who='manager'
      where c.name='Oficina Jornada' and t.cnpj is null and t.state='active'
        and t.representation_state='unconfirmed' and m.state='active' and m.role='manager')
    and not exists(select from public.memberships m cross join qa286.receipt r
      where m.company_id<>r.company or m.state<>'active'
         or not exists(select from qa286.actors a where m.user_id=a.actor and m.role=a.who))
    and not exists(select from private.profile_registrations where state='approved')
    and (select count(*) from private.membership_link_policy_v1 where not enabled)=2
    and not exists(select from pg_proc p
      where p.pronamespace in ('private'::regnamespace,'public'::regnamespace)
        and p.proname like '%membership_secret_link%'
        and (has_function_privilege('authenticated',p.oid,'execute')
          or has_function_privilege('anon',p.oid,'execute')))
$$;

create function qa286.authorize(company_id uuid, kind text, issuing boolean, request_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare r qa286.receipt; intended text;
begin
  select * into strict r from qa286.receipt for update;
  intended := case when issuing and kind='staff' then 'manager'
                   when issuing and kind='patient' then 'staff'
                   when not issuing then kind end;
  if r.closed is not null or r.company is distinct from company_id
    or not exists(select from qa286.actors a where a.who=intended and a.actor=auth.uid()
                    and a.sid::text=auth.jwt()->>'session_id')
    or not private.membership_link_actor_live_v1() or not qa286.ready()
    or (issuing and exists(select from private.membership_secret_links_v1 l
        where l.company_id=r.company and l.kind=authorize.kind and l.id<>request_id))
    or clock_timestamp()<r.started or clock_timestamp()>=r.deadline
  then raise exception 'Unavailable'; end if;
end$$;
revoke all on all functions in schema qa286 from public,anon,authenticated;
grant execute on function qa286.authorize(uuid,text,boolean,uuid) to membership_link_runtime;
