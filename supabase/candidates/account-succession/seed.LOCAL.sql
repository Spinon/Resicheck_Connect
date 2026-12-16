-- Run once in ephemeral GoTrue lab, after signup through the app.
do $$
declare a uuid; b uuid; owner_id uuid; x uuid; y uuid; client_id uuid;
begin
 if (select count(*) from auth.users)<>6 or exists(select from auth.users where email not like '%@example.invalid' or email_confirmed_at is null)
 then raise exception 'Wrong test population';end if;
 insert into account_exit.principals select id, case email when 'davi@example.invalid' then 'operator'
    when 'caio@example.invalid' then 'service' else 'human' end from auth.users;
 insert into private.platform_grants select id,'users:metadata:read' from auth.users where email='davi@example.invalid';
 select id into strict owner_id from auth.users where email='gestor@example.invalid';
 select id into strict x from auth.users where email='ana@example.invalid';
 select id into strict y from auth.users where email='bruno@example.invalid';
 select id into strict client_id from auth.users where email='cliente@example.invalid';
 insert into public.companies(name) values ('Norte') returning id into a;
 insert into public.companies(name) values ('Sul') returning id into b;
 insert into private.company_controls(company_id,state) values(a,'active'),(b,'active');
 insert into public.memberships(company_id,user_id,role,state) values
 (a,owner_id,'manager','active'),(b,owner_id,'manager','active'),(a,x,'staff','active'),(b,y,'staff','active'),
 (a,client_id,'patient','active'),(b,client_id,'staff','pending');
 insert into public.conversations(company_id,patient_id,last_sequence) values(a,client_id,1);
 insert into public.messages(company_id,conversation_id,sender_id,sender_role,sequence,body)
   select a,id,client_id,'patient',1,'Histórico sintético' from public.conversations where company_id=a and patient_id=client_id;
end $$;