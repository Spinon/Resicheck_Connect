-- APP-199. Read-only readiness check. No identity, address, token or customer row.
-- A registered dedicated capability is required in addition to MFA.
select
  to_regprocedure('public.connect_account_exit_v1(jsonb)') is not null as exit_rpc,
  to_regnamespace('account_exit') is not null as exit_registry,
  exists(select from pg_constraint
         where conrelid='platform_admin.capabilities'::regclass and contype='c'
           and position('account.delete' in pg_get_constraintdef(oid))>0) as supports_proposed_account_delete,
  exists(select from platform_admin.capabilities where capability='account.delete') as proposed_capability_granted,
  to_regprocedure('moderation.restricted(text,uuid)') is not null as moderation_check,
  to_regclass('private.audio_inspectors') is not null as audio_registry,
  to_regclass('private.image_inspectors') is not null as image_registry,
  to_regclass('connect_image_v2.image_v2_principals') is not null as image_v2_registry,
  to_regclass('platform_admin.operators') is not null as operator_registry,
  (select count(*) from private.company_controls c
   where c.state='active' and c.cnpj is not null and not exists (
     select from public.memberships m where m.company_id=c.company_id
       and m.role='manager' and m.state='active'
   )) as registered_active_without_manager;
