-- Owner-only observation before opening, after expiration/revocation and after rollback.
select
  (select count(*) from connect_invite_qa.windows where revoked is null and deadline>clock_timestamp()) as before_deadline,
  (select count(*) from connect_invite_qa.windows where revoked is null and deadline<=clock_timestamp()) as expired_not_recorded,
  (select count(*) from connect_invite_qa.links l join connect_invite_qa.windows w on w.id=l.ticket
   where w.revoked is null and w.deadline>clock_timestamp() and l.used is null and l.expires>clock_timestamp()) as unspent_before_deadline,
  (select count(*) from connect_invite_qa.links where used is not null) as consumed,
  (select count(*) from connect_invite_qa.events where action='accepted') as accepted,
  (select count(*) from connect_invite_qa.actors a join auth.sessions s on s.user_id=a.actor) as roster_sessions,
  (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like 'qa286%') as wrappers,
  (select count(*) from pg_proc where pronamespace='connect_invite_qa'::regnamespace
      and has_function_privilege('authenticated',oid,'execute')) as callable_bridges,
  (select count(*) from private.membership_link_policy_v1 where enabled) as enabled_global;
