-- APP-289. Only the authenticated applicant may repair a saved mismatch.
-- Null name reads the correction hint, never a prior proof or session.
-- Apply as one transaction. Revert by dropping the public wrapper first,
-- then its private implementation. Do not undo applicant edits or history.
create function private.review_pending_company_name_v1(p_request uuid,p_previous text,p_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  r private.company_registrations;
  snap bytea;
  changed bytea;
begin
  perform pg_advisory_xact_lock_shared(78104,0);
  actor := private.company_registry_job_actor();
  if actor is null or p_request is null or p_previous is null
     or private.company_correction_runtime_vacant(p_request) is not true
  then perform private.hmac_model_fail('P0001'); end if;
  -- The existing correction guard locks the applicant, company and controls,
  -- checks absence of memberships, representation and administrative decisions.
  select cr.* into strict r from private.company_registrations cr
    join public.companies c on c.id=cr.company_id
    where cr.requester_id=actor and cr.request_id=p_request and cr.state='pending'
      and c.name=p_previous;
  snap := private.company_registry_snapshot(actor,p_request);
  if snap is null or exists(select 1 from private.company_controls cc where cc.cnpj=r.cnpj)
    or not exists(select 1 from private.company_registry_jobs j
      where j.subject=actor and j.request_id=p_request and j.company_id=r.company_id
        and j.request_snapshot=snap and j.state='mismatch')
    or exists(select 1 from private.company_registry_jobs j
      where j.subject=actor and j.request_id=p_request and j.request_snapshot=snap
        and j.state in ('checking','pending','ready'))
    or exists(select 1 from private.company_registry_proofs p
      where p.subject=actor and p.request_id=p_request and p.revoked_at is null)
  then
    if p_name is null then return jsonb_build_object('review',false); end if;
    perform private.hmac_model_fail('P0001');
  end if;
  if p_name is null then return jsonb_build_object('review',true,'cnpj',r.cnpj); end if;
  if p_name=p_previous or p_name<>btrim(p_name)
    or private.onboarding_text_valid(p_name,160,true) is not true
    or private.company_registry_legal_name_key(p_name) is null
  then perform private.hmac_model_fail('P0001'); end if;
  update public.companies set name=p_name where id=r.company_id and name=p_previous;
  if not found then perform private.hmac_model_fail('P0001'); end if;
  changed := private.company_registry_snapshot(actor,p_request);
  -- Never revive an older job by cycling the name back to a previous snapshot.
  if changed is null or changed=snap or private.company_registry_job_actor() is distinct from actor
     or exists(select 1 from private.company_registry_jobs j where j.subject=actor
       and j.request_id=p_request and j.request_snapshot=changed)
  then perform private.hmac_model_fail('P0001'); end if;
  return jsonb_build_object('updated',true);
exception when others then
  perform private.hmac_model_fail('P0001');
  return null;
end $$;
alter function private.review_pending_company_name_v1(uuid,text,text) owner to connect_hmac_registration;
create function public.review_pending_company_name_v1(p_request uuid,p_previous text,p_name text)
returns jsonb language sql security invoker set search_path='' as $$
  select private.review_pending_company_name_v1(p_request,p_previous,p_name)
$$;
revoke all on function private.review_pending_company_name_v1(uuid,text,text),
  public.review_pending_company_name_v1(uuid,text,text) from public,anon,authenticated;
grant execute on function private.review_pending_company_name_v1(uuid,text,text),
  public.review_pending_company_name_v1(uuid,text,text) to authenticated;
