begin;
-- Candidate for the moderated catalog. Abort if another change has landed here.
do $precondition$
declare
  previous_body constant text := $body$
  select moderation.chat_allowed(p_company) and
    (private.has_role(p_company,'staff') or (auth.uid()=p_patient and private.has_role(p_company,'patient')))
$body$;
begin
  if (select btrim(prosrc, E' \t\r\n') from pg_proc where oid='private.can_chat(uuid,uuid)'::regprocedure)
      is distinct from btrim(previous_body, E' \t\r\n') then
    raise exception 'Unexpected can_chat contract';
  end if;
end $precondition$;

create or replace function private.can_chat(p_company uuid,p_patient uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select moderation.chat_allowed(p_company) and
    case when auth.uid() = p_patient then
      private.has_role(p_company,'patient') and not private.has_role(p_company,'staff')
    else private.has_role(p_company,'staff') end
$$;
commit;
