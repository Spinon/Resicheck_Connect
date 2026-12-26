-- APP-290: run only on the isolated scenario after a successful restart.
-- One fixture company, initial mismatch, explicitly withdrawn ready proof,
-- new verification and one confirmed manager. No real identifiers required.
do $test$
declare
  final_request uuid;
  actor uuid;
  shell uuid;
begin
  select request_id, requester_id, company_id into strict final_request, actor, shell
    from private.company_registrations where state='approved';
  if (select count(*) from public.companies) <> 1
    or (select count(*) from private.company_registrations) <> 1
    or (select count(*) from public.memberships where state='active') <> 1
    or not exists(select from public.memberships where company_id=shell and user_id=actor and role='manager' and state='active')
    or not exists(select from private.company_controls
      where company_id=shell and state='active' and representation_state='unconfirmed')
    or not exists(select from private.company_registry_proofs
      where subject=actor and request_id=final_request and consumed_operation is not null)
    or not exists(select from private.company_registry_proofs p
      join private.company_correction_events e using(subject,request_id)
      where e.action='withdrawn' and p.revoked_at is not null)
    or exists(select from private.company_correction_events e
      where e.action='withdrawn' and
        (e.request_id=final_request
          or not exists(select from private.company_request_history h
            where h.request_id=e.request_id and h.subject=e.subject)
          or exists(select from private.company_registry_jobs j
            where j.request_id=e.request_id and j.subject=e.subject and j.state<>'retired')
          or exists(select from private.company_registry_proofs p
            where p.request_id=e.request_id and p.subject=e.subject and p.revoked_at is null)))
  then raise exception 'APP-290: unexpected state after restart'; end if;
end $test$;
