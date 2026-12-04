-- Synthetic actors and assertions are set up by the existing SQL/RLS fixture.
\set a '30000000-0000-4000-8000-000000000001'
\set b '30000000-0000-4000-8000-000000000002'
\set staff '10000000-0000-4000-8000-000000000002'
\set invite_a '60000000-0000-4000-8000-000000000001'
\set invite_b '60000000-0000-4000-8000-000000000005'
\set token 'synthetic-invite-token-only-0000000001'
set local role authenticated;
select pg_temp.actor(2);
select pg_temp.assert_true(public.my_connect_staff_employer()->>'company_id'=:'a','0.0.40 employer A');
select pg_temp.expect_error(format('select public.request_staff(%L)',:'b'),'P0001','0.0.40 rejects second request');
reset role;

-- REHEARSE CANDIDATE
set local role authenticated;
select pg_temp.actor(2);
select public.request_staff(:'b');
select public.request_staff(:'b');
select pg_temp.assert_true(public.my_connect_staff_employer()->>'company_id'=:'a','pending B preserves singular A');
select pg_temp.expect_error(format('select public.connect_staff_inbox(%L,null)',:'b'),'P0001','pending B has no inbox');
select pg_temp.actor(1);
select pg_temp.expect_error(format('select public.approve_staff(%L,%L)',:'b',:'staff'),'P0001','manager A cannot approve B');
select pg_temp.actor(6);
select public.approve_staff(:'b',:'staff');
select pg_temp.actor(2);
select pg_temp.assert_true(
 (select array_agg(item->>'company_id' order by item->>'company_id') from
  jsonb_array_elements(public.my_connect_memberships(null,null)->'items') item where item->>'role'='staff' and item->>'state'='active')
 =array[:'a',:'b'], 'directory returns A and B');
select pg_temp.expect_error('select public.my_connect_staff_employer()','P0001','singular reader refuses ambiguous result');
select pg_temp.assert_true((select count(*)=2 and bool_and(item->>'company_id'=:'a') from
 jsonb_array_elements(public.connect_staff_inbox(:'a',null)->'items') item),'only A in inbox A');
select pg_temp.assert_true((select count(*)=2 and bool_and(item->>'company_id'=:'b') from
 jsonb_array_elements(public.connect_staff_inbox(:'b',null)->'items') item),'only B in inbox B');
select pg_temp.actor(1);
select pg_temp.expect_error(format('select public.revoke_staff(%L,%L)',:'b',:'staff'),'P0001','manager A cannot revoke B');
select public.revoke_staff(:'a',:'staff');
select pg_temp.actor(2);
select pg_temp.expect_error(format('select public.connect_staff_inbox(%L,null)',:'a'),'P0001','revoked A is closed');
select pg_temp.assert_true(public.my_connect_staff_employer()->>'company_id'=:'b' and
 jsonb_array_length(public.connect_staff_inbox(:'b',null)->'items')=2,'B remains active in the same session');
select pg_temp.expect_error(format('select public.request_staff(%L)',:'a'),'P0001','revoked A is not restored');
select pg_temp.actor(8);
select pg_temp.assert_true(public.my_connect_staff_employer()=jsonb_build_object('state','none'),'empty legacy result');
select public.accept_staff_invite(:'invite_a',:'token');
select public.accept_staff_invite(:'invite_b',:'token');
select public.accept_staff_invite(:'invite_b',:'token');
select pg_temp.assert_true((select count(*)=2 from jsonb_array_elements(public.my_connect_memberships(null,null)->'items') item
 where item->>'role'='staff' and item->>'state'='active'),'targeted invitation activates both links');
reset role;
select pg_temp.assert_true((select count(*)=3 and
 count(*) filter(where company_id=:'b' and action='staff-requested')=1 and
 count(*) filter(where company_id=:'b' and action='staff-approved')=1 and
 count(*) filter(where company_id=:'a' and action='staff-revoked')=1
 from private.audit_events where target_id=:'staff'),'audit has every expected transition once');
select pg_temp.assert_true((select count(*)=2 and count(distinct company_id)=2 from private.audit_events
 where action='staff-invite-accepted' and target_id in (:'invite_a',:'invite_b')),'invitation replay keeps its single receipt');
rollback;
\echo MULTI_STAFF_CASES_PASSED
