-- Disposable fixture only. Models the moderation decision; uses the original RLS policies.
create schema moderation;
    create function moderation.chat_allowed(uuid) returns boolean language sql stable as
      $$ select current_setting('fixture.allow_chat',true) is distinct from 'off' $$;
create or replace function private.can_chat(p_company uuid,p_patient uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select moderation.chat_allowed(p_company) and
    (private.has_role(p_company,'staff') or (auth.uid()=p_patient and private.has_role(p_company,'patient')))
$$;
