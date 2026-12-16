-- APP-286 / Connect. Read only. Compare this baseline with pins.json.
-- A match says nothing about permission to arm the lab or expose a schema.
with pinned as (select key as name,value as digest from jsonb_each_text('{
  "private.accept_membership_secret_link_v1": "74a705b61c2b8c7965b6d2883dc00616",
  "private.issue_membership_secret_link_v1": "65ebebfc193b94981cf6aca7dbd4d504",
  "private.list_membership_secret_links_v1": "0dfe9d741799def9f88890d3347b12d5",
  "private.membership_link_actor_live_v1": "61de782d513ac58b8b636b465bd380e3",
  "private.membership_link_effect_v1": "ecdeaec5681579aa410c71995cf0f5e2",
  "private.membership_link_issuer_live_v1": "12c46c821ee450b75e45998902bffb79",
  "private.membership_link_receipt_v1": "b895efb5a0feea03c36ee1cd3ce36909",
  "private.membership_link_subject_v1": "1da12e5dc84f3d8bd96160e2c518aed3",
  "private.revoke_membership_secret_link_v1": "d046c95ddeec2246c1e785db172c69b1",
  "public.accept_membership_secret_link_v1": "69347756268ac1a1c016880f0933a015",
  "public.issue_membership_secret_link_v1": "4e1d0022ff6e671c05760ab6e44a4f57",
  "public.list_membership_secret_links_v1": "101a60507639b0317b88370e5d618806",
  "public.revoke_membership_secret_link_v1": "fb37d52af539597275b8682aaad063f2"
}'::jsonb)),
f as (select n.nspname||'.'||p.proname as name,md5(replace(p.prosrc,chr(13),'')) digest,p.oid,p.proowner,p.prosecdef,n.nspname as scope,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and (p.proname like '%membership_secret_link%' or p.proname like 'membership_link_%')),
operations as (select * from f where proname like '%membership_secret_link%'),
w as (select value->>'state' as state from private.membership_link_installation_v1 cross join lateral jsonb_each(proof_windows_v1))
select statement_timestamp() at time zone 'UTC' as utc,(select count(*) from f) as bodies,
(select count(*) from f join pinned using(name,digest)) matching,(select count(*) from operations) as operations,
(select count(*) from operations where proowner='membership_link_runtime'::regrole and scope='private' and prosecdef) as managed_private,
(select count(*) from operations where scope='public' and not prosecdef) as public_invoker,
(select count(*) from operations cross join (values ('anon'),('authenticated'),('service_role')) as roles(r) where has_function_privilege(r,oid,'EXECUTE')) as effective_execute_of_24,
(select count(*) from w) as receipts,(select count(*) from w where state is distinct from 'closed') as not_closed,
(select jsonb_object_agg(kind,enabled) from private.membership_link_policy_v1) as flags,
(select count(*) from private.membership_secret_links_v1 where consumed_by is null and revoked_at is null and expires_at>clock_timestamp()) as unused_live_links,
not has_schema_privilege('postgres','private','CREATE') and not has_schema_privilege('membership_link_runtime','private','CREATE') and not exists(select 1 from pg_auth_members where roleid in('connect_hmac_registration'::regrole,'membership_link_runtime'::regrole)and member='postgres'::regrole and(inherit_option or set_option)) as maintenance_closed,
(select count(*) from pg_proc where proname ilike '%invite%qa%' or proname ilike '%qa%invite%' or proname ilike '%link%qa%' or proname ilike '%qa%link%') as qa_invite_handlers,
(select jsonb_agg(version order by version) from supabase_migrations.schema_migrations where name like '%membership%link%' or name like '%invite%window%') as versions,
to_regnamespace('qa286') is not null as lab_schema_present,
exists(select from pg_extension where extname='pg_cron') as cron_present,
(select count(*) from pg_roles r cross join (values('select'),('insert'),('update'),('delete')) as x(priv)
 where r.rolname in ('anon','authenticated','service_role') and
 has_table_privilege(r.oid,'private.membership_link_policy_v1',priv)) as policy_privileges,
(select count(*) from pg_roles where rolname='membership_link_runtime' and
 not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolinherit)) as restricted_runtime;
