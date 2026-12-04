import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startLocalPostgres} from '../../tests/local-postgres-harness.mjs';

const read = async file => (await readFile(new URL(file, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
function section(source, start, end) {
  assert.equal(source.split(start).length, 2, start);
  const offset = source.indexOf(start);
  const stop = source.indexOf(end, offset + start.length);
  assert.ok(stop > offset, end);
  return source.slice(offset, stop);
}

// Exercise the shipped RPC bodies and their original ACLs on the foundation fixture.
// This is a behavior test, not an installer/ownership rehearsal for a hosted catalog.
const db = await startLocalPostgres('staff-multi-company');
try {
  await db.sql('auth', await read('../../tests/postgres-auth-fixture.sql'));
  await db.sql('foundation', await read('../../migrations/20261106200713_connect_foundation.sql'));
  const migration = await read('../../migrations/20261109010823_connect_membership_read_homolog.sql');
  const directory = section(migration,'create function private.membership_directory_actor()', 'do $$begin\n if exists(select 1 from pg_proc');
  const request = section(migration,'create or replace function private.request_staff(', '-- Pinned source: supabase/candidates/single-staff-employer/own-employer');
  const employer = section(migration,'create function private.connect_own_staff_employer()', '-- Pinned source: supabase/candidates/company-search-normalization');
  await db.sql('read-contract', directory + request + employer);

  const baseline = `select jsonb_build_object('index',pg_get_indexdef('public.staff_one_active_company'::regclass),
    'functions',(select jsonb_agg(md5(pg_get_functiondef(oid)) order by oid) from pg_proc
      where pronamespace='private'::regnamespace),'members',(select count(*) from public.memberships),
    'audit',(select count(*) from private.audit_events));`;
  const before = (await db.sql('before',baseline)).output.trim();
  const seed = (await read('../../tests/rls_cases.sql')).split('-- Check privileges/structure');
  assert.equal(seed.length,2);
  const cases = (await read('./cases.sql')).split('-- REHEARSE CANDIDATE');
  assert.equal(cases.length,2);
  const result = await db.sql('normal-rpc',seed[0] + cases[0] + await read('./rehearsal.sql') + cases[1]);
  assert.ok(result.output.includes('MULTI_STAFF_CASES_PASSED'));
  assert.equal((await db.sql('after-rollback',baseline)).output.trim(),before);
  console.log('PASS: legacy contract, request, manager approval, targeted invite, directory, scoped inbox and revocation, audit, full rollback');
} finally {
  await db.stop();
}
