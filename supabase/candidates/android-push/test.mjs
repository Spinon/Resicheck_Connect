import {checkDispatch} from './dispatch-integration.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startLocalPostgres} from '../../tests/local-postgres-harness.mjs';
const read = file => readFile(new URL(file,import.meta.url),'utf8');
const db = await startLocalPostgres('android-push-registration');
try {
  await db.sql('auth',await read('../../tests/postgres-auth-fixture.sql'));
  await db.sql('base',await read('../../migrations/20261106200713_connect_foundation.sql'));
  // These three dependencies stand in for the released removal/moderation catalogs.
  // Their data is disposable; actor/session validity and chat tables use the foundation.
  await db.sql('dependencies',`
    create schema moderation;
    create function moderation.restricted(text,uuid) returns boolean language sql stable as
      $$select $2::text=current_setting('fixture.restricted',true) is true$$;
    create function moderation.exit_restricted(text,uuid) returns boolean language sql stable security definer
      set search_path='' as $$select moderation.restricted($1,$2)$$;
    revoke all on function moderation.restricted(text,uuid) from public;
    create table private.message_removals_all(message_id uuid);
    create table private.message_removals_self(message_id uuid,user_id uuid);`);
  await db.sql('registry',await read('registration.sql'));
  await db.sql('destinations',await read('destinations.sql'));
  await db.sql('receive',await read('receive.sql'));
  const seed=(await read('../../tests/rls_cases.sql')).split('-- Check privileges/structure');
  assert.equal(seed.length,2);
  await db.sql('scenarios',seed[0]+await read('cases.sql'));
  await checkDispatch(db,seed[0]);
  console.log('PASS: real database selection to loopback HTTP provider, enrollment, message and revocation');
  console.log('PASS: pending, confirmed, ordinary caller isolation, other company, revoked membership, dual role, moderation, removed, logout');
} finally { await db.stop(); }
