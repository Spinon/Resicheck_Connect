-- APP-290. Owner maintenance in one transaction. Replace in place, keep ACLs.
-- No backfill or changes to active companies, pending requests or real rejections.
-- Original bodies in supabase/maintenance/app290/rollback.sql.
CREATE OR REPLACE FUNCTION private.request_company_before_limits(p_request uuid, p_name text, p_address text, p_phone text, p_cnpj text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_subject uuid; prior_request uuid; reply jsonb;
begin
  perform pg_advisory_xact_lock_shared(78104,0);v_subject:=private.onboarding_actor();perform private.hmac_model_lock();
  perform pg_advisory_xact_lock(78103,hashtext(v_subject::text));
  if private.onboarding_actor()<>v_subject or exists(select 1 from private.company_request_history where subject=v_subject and request_id=p_request) then perform private.hmac_model_fail('P0001');end if;
  -- A withdrawal is not a rejection by a reviewer. Only restart one's own
  -- withdrawn request, under the original applicant lock and admission budget.
  select r.request_id into prior_request from private.company_registrations r
    where r.requester_id=v_subject and r.cnpj=p_cnpj and r.state='rejected'
      and exists (select from private.company_correction_events e
        where e.subject=r.requester_id and e.request_id=r.request_id and e.action='withdrawn')
    for update;
  if found then
    -- Use the same unverified company shell for audit FKs. No approval,
    -- contact data, trade name, session or proof carries over to p_request.
    -- The existing correction path checks eligibility and vacancy under lock.
    reply:=private.company_correction_resubmit_before_limits(
      prior_request,p_request,p_name,p_address,p_phone,p_cnpj);
    update public.companies set trade_name=null
      where id=(reply->>'company_id')::uuid and trade_name is not null;
    -- Retire historical work from installations predating this migration.
    update private.company_registry_jobs
      set state='retired',lease_id=null,lease_expires_at=null,updated_at=clock_timestamp()
      where subject=v_subject and request_id=prior_request and state<>'retired';
    update private.company_registry_proofs set revoked_at=clock_timestamp()
      where subject=v_subject and request_id=prior_request and consumed_operation is null and revoked_at is null;
    return reply;
  end if;
  return private.request_company_before_correction(p_request,p_name,p_address,p_phone,p_cnpj);
exception when others or query_canceled or assert_failure then perform private.hmac_model_fail(sqlstate);return null;
end$function$;

CREATE OR REPLACE FUNCTION private.registration_company_page(p_after uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_subject uuid;result jsonb;
begin
  perform pg_advisory_xact_lock_shared(78104,0);v_subject:=private.onboarding_actor();
  with page as (select r.request_id,row_number() over(order by r.request_id) position from private.company_registrations r
      where r.requester_id=v_subject
      and not exists (
        select from private.company_correction_events e
        where e.subject=r.requester_id and e.request_id=r.request_id and e.action='withdrawn')
      and (p_after is null or r.request_id>p_after) order by r.request_id limit 11)
    select jsonb_build_object('request_ids',coalesce(jsonb_agg(request_id order by request_id) filter(where position<=10),'[]'::jsonb),
      'has_more',count(*)>10,'next_cursor',case when count(*)>10 then (select request_id from page where position=10) else null end) into result from page;
  return result;
exception when others or query_canceled or assert_failure then perform private.hmac_model_fail(sqlstate);return null;
end$function$;

CREATE OR REPLACE FUNCTION private.my_company_registration_index()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare subject uuid; result jsonb;
begin
  perform pg_advisory_xact_lock_shared(78104,0);
  subject:=private.onboarding_actor();
  select jsonb_build_object('request_ids',coalesce(jsonb_agg(s.request_id order by s.request_id) filter(where s.position<=10),'[]'::jsonb),'has_more',count(*)>10)
    into result from (select r.request_id,row_number() over(order by r.request_id) as position
      from private.company_registrations r where r.requester_id=subject
      and not exists (
        select from private.company_correction_events e
        where e.subject=r.requester_id and e.request_id=r.request_id and e.action='withdrawn')
      order by r.request_id limit 11) s;
  return result;
end $function$;

CREATE OR REPLACE FUNCTION private.company_correction_close(p_subject uuid, p_request uuid, p_reason text, p_operation uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare item private.company_registrations;prior private.company_correction_events;v_subject uuid;
begin
  perform pg_advisory_xact_lock_shared(78104,0);v_subject:=private.onboarding_actor();perform private.hmac_model_lock();
  if p_subject is distinct from v_subject or p_request is null or p_operation is null or p_reason is null or p_reason not in ('rejected','withdrawn') then perform private.hmac_model_fail('P0001');end if;
  perform pg_advisory_xact_lock(78103,hashtext(p_subject::text));
  select * into prior from private.company_correction_events where subject=p_subject and operation_id=p_operation;
  if found then
    if prior.action=p_reason and prior.request_id=p_request and private.onboarding_actor()=v_subject and private.company_correction_runtime_vacant(p_request) then return true;end if;perform private.hmac_model_fail('P0001');
  end if;
  select * into strict item from private.company_registrations where requester_id=p_subject and request_id=p_request and state='pending';
  if not private.company_correction_runtime_vacant(p_request) then perform private.hmac_model_fail('P0001');end if;
  perform private.company_correction_archive(p_subject,p_request);
  if p_reason='withdrawn' then
    update private.company_registry_jobs
      set state='retired',lease_id=null,lease_expires_at=null,updated_at=clock_timestamp()
      where subject=v_subject and request_id=p_request and state<>'retired';
    update private.company_registry_proofs set revoked_at=clock_timestamp()
      where subject=v_subject and request_id=p_request and consumed_operation is null and revoked_at is null;
  end if;
  update private.company_registrations set state='rejected' where id=item.id;
  insert into private.company_correction_events(subject,operation_id,request_id,action) values(p_subject,p_operation,p_request,p_reason);
  if private.onboarding_actor()<>v_subject or not private.company_correction_runtime_vacant(p_request)
   or not exists(select 1 from private.company_registrations r where r.requester_id=v_subject and r.request_id=p_request and r.state='rejected')
   or not exists(select 1 from private.company_correction_events e where e.subject=v_subject and e.operation_id=p_operation and e.request_id=p_request and e.action=p_reason)
  then perform private.hmac_model_fail('P0001');end if;

  return true;
exception when others or query_canceled or assert_failure then perform private.hmac_model_fail(sqlstate);return false;
end$function$;

CREATE OR REPLACE FUNCTION private.company_correction_resubmit(p_previous uuid, p_request uuid, p_name text, p_address text, p_phone text, p_cnpj text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_subject uuid;
begin
  perform private.registration_admit('company',p_request);
  perform pg_advisory_xact_lock_shared(78104,0);
  v_subject:=private.onboarding_actor();
  perform private.hmac_model_lock();
  perform pg_advisory_xact_lock(78103,hashtext(v_subject::text));
  -- A correction form from an older client must not reopen a withdrawal.
  if exists (select from private.company_correction_events e
      where e.subject=v_subject and e.request_id=p_previous and e.action='withdrawn')
  then perform private.hmac_model_fail('P0001');end if;
  return private.company_correction_resubmit_before_limits(p_previous,p_request,p_name,p_address,p_phone,p_cnpj);
exception when others or query_canceled or assert_failure then perform private.hmac_model_fail(sqlstate);return null;end$function$;
