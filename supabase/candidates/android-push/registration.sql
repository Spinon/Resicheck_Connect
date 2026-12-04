-- Offline candidate. The sender must prove device ownership before delivery.
begin;
create schema connect_push;
revoke all on schema connect_push from public, anon, authenticated;
create table connect_push.enrollments (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  registration_token text not null check (octet_length(registration_token) between 24 and 2048),
  important_only boolean not null,
  challenge uuid not null default gen_random_uuid(),
  requested_at timestamptz not null default now(),
  confirmed_at timestamptz
);
alter table connect_push.enrollments enable row level security;
revoke all on connect_push.enrollments from public, anon, authenticated;
create unique index one_confirmed_android_token on connect_push.enrollments(registration_token)
  where confirmed_at is not null;

-- Only an authenticated, active session can request or confirm its own enrollment.
-- Never return the secret challenge to the registering caller.
create function public.request_connect_android_push(p_token text,p_important_only boolean) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid := (auth.jwt()->>'session_id')::uuid;
begin
  if not private.active_actor() or p_important_only is null or p_token is null or octet_length(p_token) not between 24 and 2048
    or p_token ~ '[[:space:][:cntrl:]]' then raise exception 'Registration unavailable' using errcode='42501'; end if;
  insert into connect_push.enrollments as e(session_id,user_id,registration_token,important_only)
    values(sid,auth.uid(),p_token,p_important_only)
    on conflict (session_id) do update set registration_token=excluded.registration_token,
      important_only=excluded.important_only, challenge=gen_random_uuid(), requested_at=now(), confirmed_at=null
    where e.user_id=excluded.user_id and (e.important_only<>excluded.important_only or e.registration_token<>excluded.registration_token
       or (e.confirmed_at is null and e.requested_at<=now()-interval '5 minutes'));
end $$;

create function public.confirm_connect_android_push(p_challenge uuid) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid := (auth.jwt()->>'session_id')::uuid; token text;
begin
  if not private.active_actor() then raise exception 'Registration unavailable' using errcode='42501'; end if;
  select registration_token into token from connect_push.enrollments where session_id=sid
    and user_id=auth.uid() and challenge=p_challenge and confirmed_at is null
    and requested_at>now()-interval '5 minutes' for update;
  if not found then raise exception 'Registration unavailable' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(token,51));
  delete from connect_push.enrollments where registration_token=token and session_id<>sid and confirmed_at is not null;
  update connect_push.enrollments set confirmed_at=now() where session_id=sid;
end $$;

create function public.remove_connect_android_push() returns void
language sql security definer set search_path='' as $$
  delete from connect_push.enrollments where session_id=(auth.jwt()->>'session_id')::uuid and user_id=auth.uid()
$$;

revoke all on function public.request_connect_android_push(text,boolean),public.confirm_connect_android_push(uuid),
  public.remove_connect_android_push() from public, anon, authenticated;
grant execute on function public.request_connect_android_push(text,boolean),public.confirm_connect_android_push(uuid),
  public.remove_connect_android_push() to authenticated;
commit;
