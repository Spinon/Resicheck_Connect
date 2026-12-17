import {startLocalPostgres} from '../../tests/local-postgres-harness.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const read = f=>readFile(new URL(f,import.meta.url),'utf8');
const db=await startLocalPostgres('push-production-acl');
try {
  await db.sql('auth',await read('../../tests/postgres-auth-fixture.sql'));
  await db.sql('base',await read('../../migrations/20261106200713_connect_foundation.sql'));
  await db.sql('dependencies',`
   create role service_role nologin;
   create schema moderation;
   create function moderation.exit_restricted(text,uuid) returns boolean language sql stable as $$select false$$;
   create table private.message_removals_all(message_id uuid);
   create table private.message_removals_self(message_id uuid,user_id uuid);`);
  const ddl=await Promise.all(['registration.sql','destinations.sql','receive.sql','outbox.sql'].map(async f=>
    (await read(f)).replace(/^begin;\s*$/m,'').replace(/^commit;\s*$/m,'')));
  const sql=ddl.join('\n')+'\n'+await read('dispatcher-acl.sql');
  await db.sql('abort','begin;\n'+sql+'\nrollback;');
  assert.equal((await db.sql('absent',"select to_regrole('connect_push_dispatcher') is null and to_regnamespace('connect_push') is null")).output.trim(),'t');
  await db.sql('setup','begin;\n'+sql+'\ncommit;');
  const seed=(await read('../../tests/rls_cases.sql')).split('-- Check privileges/structure')[0];
  await db.sql('acl',seed+`
  select pg_temp.assert_true(not exists(select from pg_proc where proname like '%connect_android_push'
   and (has_function_privilege('service_role',oid,'execute') or has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute'))),'registration closed');
  grant execute on function public.request_connect_android_push(text,boolean) to authenticated;
  select pg_temp.actor(2);
  set local role authenticated;
  select public.request_connect_android_push('synthetic-registration-token-001',false);
  reset role;
  grant execute on function pg_temp.assert_true(boolean,text),pg_temp.expect_error(text,text,text) to connect_push_dispatcher;
  set local role connect_push_dispatcher;
  select pg_temp.expect_error('select registration_token from connect_push.enrollments','42501','no registry');
  select pg_temp.expect_error('select * from connect_push.destinations(gen_random_uuid())','42501','no unrestricted resolution');
  select pg_temp.expect_error('delete from connect_push.outbox','42501','no delete');
  select pg_temp.expect_error('update connect_push.outbox set id=gen_random_uuid()','42501','no substitution');
  select pg_temp.expect_error('update connect_push.outbox set state=''accepted''','42501','no ack before reservation');
  select pg_temp.assert_true((select count(*)=1 from connect_push.outbox o cross join lateral connect_push.resolve_pending(o.kind,o.id,o.installation)),'pending');
  update connect_push.outbox set state='unknown' where state='pending';
  select pg_temp.assert_true((select count(*)=0 from connect_push.outbox o cross join lateral connect_push.resolve_pending(o.kind,o.id,o.installation)),'no replay');
  select pg_temp.expect_error('update connect_push.outbox set state=''pending''','42501','no requeue');
  update connect_push.outbox set state='accepted' where state='unknown';
  select pg_temp.assert_true((select count(*)=1 from connect_push.outbox where state='accepted'),'ack');
  rollback;`);
  console.log('PASS migration atomic rollback, closed grants, single pending pair, no token listing, substitution, premature ACK or replay');
} finally {await db.stop();}
