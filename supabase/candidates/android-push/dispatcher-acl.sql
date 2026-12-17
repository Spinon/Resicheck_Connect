-- Run inside a single owner transaction after the registration and queue DDL.
-- No login/password, no grant to authenticated for registration until a scoped test.
create role connect_push_dispatcher nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
revoke all on schema connect_push from public, anon, authenticated, service_role;
revoke all on all tables in schema connect_push from public, anon, authenticated, service_role;
revoke all on all functions in schema connect_push from public, anon, authenticated, service_role;
grant usage on schema connect_push to connect_push_dispatcher;
grant select,update(state) on connect_push.outbox to connect_push_dispatcher;
create policy dispatch_read on connect_push.outbox for select to connect_push_dispatcher using(true);
create policy dispatch_reserve on connect_push.outbox for update to connect_push_dispatcher
 using(state in ('pending','unknown')) with check(state in ('unknown','accepted','rejected','skipped'));
create function connect_push.transition() returns trigger language plpgsql set search_path='' as $$
begin
 if (old.state='pending' and new.state in ('unknown','skipped')) or
    (old.state='unknown' and new.state in ('accepted','rejected')) then return new; end if;
 raise exception 'Invalid transition' using errcode='42501';
end $$;
revoke execute on function connect_push.transition() from public, anon, authenticated, service_role;
create trigger dispatch_transition before update of state on connect_push.outbox
 for each row execute function connect_push.transition();

-- No unrestricted resolver or device table grant. Revalidate only a queued pair.
create function connect_push.resolve_pending(k text,event uuid,installation_id uuid)
 returns table(registration_token text)
 language sql stable security definer set search_path='' as $$
  with work as (select q.kind,q.id,q.installation from connect_push.outbox q
    where (q.kind,q.id,q.installation)=(k,event,installation_id) and q.state='pending')
  select d.registration_token from work w
    cross join lateral connect_push.destinations(w.id,w.installation) d where w.kind='message'
  union all
  select d.registration_token from work w
    cross join lateral connect_push.pending_challenge(w.id,w.installation) d where w.kind='enrollment'
$$;
revoke all on function connect_push.resolve_pending(text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function connect_push.resolve_pending(text,uuid,uuid) to connect_push_dispatcher;
revoke all on function public.request_connect_android_push(text,boolean),public.confirm_connect_android_push(uuid),
 public.remove_connect_android_push(),public.can_display_connect_android_push(uuid)
 from public,anon,authenticated,service_role;
