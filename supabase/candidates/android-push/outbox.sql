-- Local candidate. Capture new events only, in their originating transaction.
begin;
create table connect_push.outbox (
  kind text not null check (kind in ('enrollment','message')),
  id uuid not null,
  installation uuid not null,
  state text not null default 'pending' check (state in ('pending','unknown','accepted','rejected','skipped')),
  queued_at timestamptz not null default clock_timestamp(),
  primary key (kind,id,installation)
);
create index push_pending on connect_push.outbox (queued_at,kind,id,installation) where state='pending';
alter table connect_push.outbox enable row level security;
revoke all on connect_push.outbox from public, anon, authenticated;

create function connect_push.queue_enrollment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into connect_push.outbox(kind,id,installation) values ('enrollment',new.challenge,new.session_id)
  on conflict do nothing;
  return null;
end $$;
create trigger queue_android_enrollment after insert or update of challenge on connect_push.enrollments
for each row when (new.confirmed_at is null) execute function connect_push.queue_enrollment();

create function connect_push.queue_message() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into connect_push.outbox(kind,id,installation)
    select 'message',new.target_id,d.installation_id from connect_push.destinations(new.target_id) d
    on conflict do nothing;
  return null;
end $$;
create trigger queue_android_message after insert on private.audit_events
for each row when (new.action='message-accepted') execute function connect_push.queue_message();

revoke all on function connect_push.queue_enrollment(), connect_push.queue_message() from public, anon, authenticated;
commit;
