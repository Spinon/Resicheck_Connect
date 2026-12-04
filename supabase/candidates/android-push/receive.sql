-- A late push cannot authorize itself. The installation and user come from
-- the live session, and only the eligibility decision leaves the database.
begin;
create function public.can_display_connect_android_push(p_event uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.active_actor() and exists (
    select from connect_push.destinations(p_event, (auth.jwt()->>'session_id')::uuid) d
    join connect_push.enrollments e on e.session_id=d.installation_id
    where e.user_id=auth.uid() and e.session_id=(auth.jwt()->>'session_id')::uuid
  )
$$;
revoke all on function public.can_display_connect_android_push(uuid) from public, anon, authenticated;
grant execute on function public.can_display_connect_android_push(uuid) to authenticated;
commit;
