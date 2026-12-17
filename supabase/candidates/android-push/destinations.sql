-- Resolve a trusted, already-accepted message immediately before dispatch.
-- The installed moderation facade delegates to restricted() without exposing its private tables.
-- Only the owner can use this internal query; no caller supplies a recipient.
begin;
create function connect_push.destinations(p_message uuid, p_installation uuid default null)
returns table(installation_id uuid, registration_token text)
language sql stable security invoker set search_path='' as $$
  select e.session_id, e.registration_token
  from public.messages m
  join public.conversations c on (c.company_id,c.id)=(m.company_id,m.conversation_id)
  join private.company_controls cc on cc.company_id=c.company_id and cc.state='active'
  join connect_push.enrollments e on e.confirmed_at is not null and e.user_id<>m.sender_id
  join auth.sessions s on s.id=e.session_id and s.user_id=e.user_id
  join private.accounts a on a.user_id=e.user_id and a.state='active'
  where m.id=p_message and (p_installation is null or e.session_id=p_installation)
  and (not e.important_only or m.important)
  and (s.not_after is null or s.not_after>now())
  and not moderation.exit_restricted('account',e.user_id)
  and not moderation.exit_restricted('company',c.company_id)
  and not exists(select from private.message_removals_all d where d.message_id=m.id)
  and not exists(select from private.message_removals_self d where d.message_id=m.id and d.user_id=e.user_id)
  and exists(select from public.memberships v where v.company_id=c.company_id and v.user_id=e.user_id and v.state='active'
    and ((e.user_id<>c.patient_id and v.role in ('staff','manager')) or (e.user_id=c.patient_id and v.role='patient')))
  and not (e.user_id=c.patient_id and exists(select from public.memberships v where v.company_id=c.company_id
    and v.user_id=e.user_id and v.role in ('staff','manager') and v.state='active'));
$$;
revoke all on function connect_push.destinations(uuid,uuid) from public, anon, authenticated;
-- Resolve one private, current enrollment challenge for the server sender.
create function connect_push.pending_challenge(p_challenge uuid, p_installation uuid)
returns table(registration_token text)
language sql stable security invoker set search_path='' as $$
  select e.registration_token
  from connect_push.enrollments e
  join auth.sessions s on s.id=e.session_id and s.user_id=e.user_id
  join private.accounts a on a.user_id=e.user_id and a.state='active'
  where e.session_id=p_installation and e.challenge=p_challenge
    and e.confirmed_at is null and e.requested_at>now()-interval '5 minutes'
    and (s.not_after is null or s.not_after>now())
    and not moderation.exit_restricted('account',e.user_id);
$$;
revoke all on function connect_push.pending_challenge(uuid,uuid) from public, anon, authenticated;
commit;
