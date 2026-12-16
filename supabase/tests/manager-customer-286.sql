-- Disposable Connect only. Append to the rls_cases.sql transaction immediately
-- before the first INSERT INTO private.platform_grants, after the manager migration.
-- Reuses the local role helpers and synthetic accounts. No remote Auth sessions.
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.assert_true((select count(*) from public.conversations)=2,'manager A sees only A');
select pg_temp.assert_true(jsonb_array_length(public.connect_staff_inbox_recent(
 '30000000-0000-4000-8000-000000000001',null,null)->'items')=2,'manager inbox');
select pg_temp.assert_true(jsonb_array_length(public.connect_staff_inbox_search(
 '30000000-0000-4000-8000-000000000001','Synthetic',null,null)->'items')=2,'manager search');
select pg_temp.assert_true(sender_id='10000000-0000-4000-8000-000000000001' and sender_role='staff','manager sends as team with own identity')
from public.send_text('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','manager286','Team reply');
select pg_temp.actor(3);
select pg_temp.assert_true(exists(select from public.messages where body='Team reply'),'customer sees reply');
select pg_temp.assert_true(not exists(select from public.conversations where patient_id<>'10000000-0000-4000-8000-000000000003'),'patient cannot read other patients');
select pg_temp.actor(6);
select pg_temp.assert_true(not exists(select from public.messages where body='Team reply'),'B cannot read A');
select pg_temp.expect_error($stmt$select public.connect_staff_inbox_recent(
 '30000000-0000-4000-8000-000000000001',null,null)$stmt$,'P0001','B cannot list A');
select pg_temp.expect_error($stmt$select public.send_text(
 '30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','other286','Not sent')$stmt$,'P0001','B cannot answer in A');
select pg_temp.actor(2);
select pg_temp.assert_true(exists(select from public.messages where body='Team reply'),'staff still sees shared history');
reset role;
insert into public.memberships(company_id,user_id,role,state) values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','patient','active');
insert into public.conversations(id,company_id,patient_id,last_sequence) values
 ('40000000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',0);
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.assert_true(not exists(select from public.conversations where patient_id='10000000-0000-4000-8000-000000000001'),'manager cannot see own chat');
select pg_temp.assert_true(jsonb_array_length(public.connect_staff_inbox_recent(
 '30000000-0000-4000-8000-000000000001',null,null)->'items')=2,'manager inbox excludes own chat');
select pg_temp.expect_error($stmt$select public.send_text(
 '30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000005','self286','Not sent')$stmt$,'P0001','manager cannot answer own chat');
reset role;
update public.memberships set state='revoked' where role='manager' and user_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.assert_true(not exists(select from public.messages),'revoked manager loses access');
select pg_temp.expect_error($stmt$select public.send_text(
 '30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','revoked286','Not sent')$stmt$,'P0001','revoked manager cannot answer');
select 'PASS assertions '||current_setting('connect_test.assertions');
rollback;
