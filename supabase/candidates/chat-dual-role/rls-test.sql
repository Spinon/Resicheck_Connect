-- Local supplement to the seed in supabase/tests/rls_cases.sql.
insert into public.memberships(company_id,user_id,role,state) values
  ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','staff','active');
set local role authenticated;
select pg_temp.actor(3);
select pg_temp.assert_true(not exists(select from public.conversations where id='40000000-0000-4000-8000-000000000001'), 'own conversation hidden');
select pg_temp.assert_true(not exists(select from public.messages where conversation_id='40000000-0000-4000-8000-000000000001'), 'own messages hidden');
select pg_temp.assert_true(exists(select from public.messages where conversation_id='40000000-0000-4000-8000-000000000002'), 'can attend another client in A');
select pg_temp.assert_true(exists(select from public.messages where conversation_id='40000000-0000-4000-8000-000000000003'), 'can read own conversation as client of B');
select pg_temp.actor(2);
select pg_temp.assert_true(exists(select from public.messages where conversation_id='40000000-0000-4000-8000-000000000001'), 'another staff member can attend');
select set_config('fixture.allow_chat','off',true);
select pg_temp.assert_true(not exists(select from public.messages), 'moderation denial still wins');
rollback;
