-- Run with ../readiness.READONLY.sql. No selected identity, email, token or conversation.
select current_user='postgres' and session_user='postgres' as owner_session,
  to_regnamespace('connect_invite_qa') is null and not exists(
    select from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'qa286%'
  ) as destination_free,
  has_database_privilege(current_database(),'create') and has_schema_privilege('public','create') as owner_ddl,
  (select bool_and(has_schema_privilege(n,'usage')) from unnest(array[
    'private','auth','account_exit','platform_admin','membership_admin','connect_image_v2']) n) as schema_usage,
  (select bool_and(has_table_privilege(rel,'select')) from unnest(array[
    'auth.users','auth.sessions','auth.mfa_amr_claims','private.accounts','private.account_identity',
    'private.email_profiles','private.company_controls','public.companies','public.memberships',
    'public.profiles','public.conversations','private.membership_link_policy_v1',
    'private.membership_link_installation_v1','private.membership_secret_links_v1',
    'private.platform_review_grants','private.platform_grants','membership_admin.grants','private.audio_inspectors',
    'private.image_inspectors','connect_image_v2.image_v2_principals','platform_admin.operators','account_exit.principals'
  ]) rel) as tables_readable,
  (select bool_and(has_table_privilege('private.staff_invitations',p)) from
    unnest(array['select','insert','update']) p) as staff_effect,
  (select count(*)=7 and bool_and(p.proowner='postgres'::regrole and has_function_privilege(p.oid,'execute')
    and md5(replace(p.prosrc,chr(13),''))=v.h) from (values
      ('membership_link_actor_live_v1','61de782d513ac58b8b636b465bd380e3'),
      ('membership_link_issuer_live_v1','12c46c821ee450b75e45998902bffb79'),
      ('active_actor','f96c884eeff0ed9f8cadd6d77ec8942d'),
      ('lock_accounts','3cf1547b8c479857d6abec4a6d5cb9d7'),
      ('company_active','3adbbf77cea97be757fe3b0d292c860f'),
      ('accept_staff_invite','a56614f026a8c0c92226cb6df9b1d153'),
      ('link_patient','81f98eebf2dd43d69ad08b23006ba724')
    ) v(n,h) join pg_proc p on p.pronamespace='private'::regnamespace and p.proname=v.n) as pinned_effects,
  (select count(*)=2 and bool_and(not enabled) from private.membership_link_policy_v1) as policies_closed,
  not exists(select from private.membership_link_installation_v1 m,
    lateral jsonb_each(m.proof_windows_v1) w where w.value->>'state' is distinct from 'closed') as administrative_idle;
