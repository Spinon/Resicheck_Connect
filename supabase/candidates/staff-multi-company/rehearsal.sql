-- Rehearsal fragment consumed inside the disposable harness transaction only.
do $guard$
begin
  if current_user <> 'synthetic_cleanup_owner'
     or inet_server_addr() <> '127.0.0.1'::inet
     or to_regprocedure('pg_temp.assert_true(boolean,text)') is null then
    raise exception 'Requires the disposable staff rehearsal';
  end if;
  if exists (select 1 from (values
    ('private.request_staff(uuid)'::regprocedure,'401d6dbb343e1fca46f0aa1810869cc1ddc3b2b303239172c1ebe1a2edbce0bf'),
    ('private.approve_staff(uuid,uuid)'::regprocedure,'6ecc588e51a86b70d86ba3e6114d9681f329e41a0431ac13b3ba8dac2c72c0b3'),
    ('private.accept_staff_invite(uuid,text)'::regprocedure,'0911bcc13c848918b916447edc05ff4b3b34d1820533a9a367669f2a97820349'),
    ('private.connect_own_staff_employer()'::regprocedure,'e0f1b3c971207686740bf3eda7c1ad7e3580d6067ac0bf8eed18b04bb71dca72')
  ) as expected(proc, digest)
    join pg_proc p on p.oid=expected.proc
    where encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') <> expected.digest) then
    raise exception 'Unexpected membership contract';
  end if;
end $guard$;

-- The composite primary key remains (company_id,user_id,role).
drop index public.staff_one_active_company;
create or replace function private.request_staff(p_company uuid) returns void language plpgsql security definer set search_path='' as $$
declare current_state text;
begin
  if not private.active_actor() then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  perform private.lock_accounts(array[auth.uid()]);
  if not private.active_actor() or not private.company_active(p_company) then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  select state into current_state from public.memberships where company_id=p_company and user_id=auth.uid() and role='staff';
  if current_state in ('active','pending') then return; end if;
  if current_state='revoked' then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  insert into public.memberships(company_id,user_id,role,state) values(p_company,auth.uid(),'staff','pending');
  insert into private.audit_events(actor_id,company_id,action,target_id) values(auth.uid(),p_company,'staff-requested',auth.uid());
end $$;

create or replace function private.accept_staff_invite(p_invite uuid,p_token text) returns void language plpgsql security definer set search_path='' as $$
declare invitation private.staff_invitations; current_state text;
begin
  if not private.active_actor() or p_token is null or char_length(p_token) not between 32 and 256 then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  select * into invitation from private.staff_invitations where id=p_invite;
  if not found then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  perform private.lock_accounts(array[auth.uid(),invitation.issuer_id]);
  select * into invitation from private.staff_invitations where id=p_invite for update;
  if not private.active_actor() or invitation.revoked or invitation.expires_at<=now() or invitation.recipient_id<>auth.uid()
    or invitation.token_hash<>sha256(convert_to(p_token,'UTF8')) or not private.company_active(invitation.company_id)
    or not exists(select 1 from public.memberships m join private.accounts a on a.user_id=m.user_id
      where m.company_id=invitation.company_id and m.user_id=invitation.issuer_id and m.role='manager' and m.state='active' and a.state='active')
    then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  select state into current_state from public.memberships where company_id=invitation.company_id and user_id=auth.uid() and role='staff';
  if invitation.consumed_by is not null then
    if invitation.consumed_by=auth.uid() and current_state='active' then return; end if;
    raise exception using errcode='P0001',message='Operação indisponível';
  end if;
  if current_state='revoked'
    then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  insert into public.memberships(company_id,user_id,role,state) values(invitation.company_id,auth.uid(),'staff','active')
    on conflict(company_id,user_id,role) do update set state='active';
  update private.staff_invitations set consumed_by=auth.uid() where id=p_invite;
  insert into private.audit_events(actor_id,company_id,action,target_id) values(auth.uid(),invitation.company_id,'staff-invite-accepted',p_invite);
exception when unique_violation then raise exception using errcode='P0001',message='Operação indisponível';
end $$;

create or replace function private.approve_staff(p_company uuid,p_user uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.active_actor() then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  perform private.lock_accounts(array[auth.uid(),p_user]);
  if not private.has_role(p_company,'manager') or not exists(select 1 from private.accounts where user_id=p_user and state='active')
    then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  update public.memberships set state='active' where company_id=p_company and user_id=p_user and role='staff' and state='pending';
  if not found then raise exception using errcode='P0001',message='Operação indisponível'; end if;
  insert into private.audit_events(actor_id,company_id,action,target_id) values(auth.uid(),p_company,'staff-approved',p_user);
exception when unique_violation then raise exception using errcode='P0001',message='Operação indisponível';
end $$;

create or replace function private.connect_own_staff_employer() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not private.active_actor() then raise exception using errcode='P0001',message='Operação indisponível';end if;
 select jsonb_build_object('state','active','company_id',m.company_id,'name',c.name,'company_available',exists(select 1 from private.company_controls cc where cc.company_id=m.company_id and cc.state='active')) into strict result
 from public.memberships m join public.companies c on c.id=m.company_id
 where m.user_id=auth.uid() and m.role='staff' and m.state='active';
 return result;
exception
 when no_data_found then return jsonb_build_object('state','none');
 when too_many_rows then raise exception using errcode='P0001',message='Operação indisponível';
end$$;
