import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
import {startLocalPostgres} from '../../tests/local-postgres-harness.mjs';
import {fixtureDatabase, A, B, actor} from './open-chat/fixture-db.mjs';

const release = '33cf3ea1f1f056daa536bffd751cd33c998a609c';
const shipped = path => execFileSync('git', ['show', release + ':' + path], {encoding: 'utf8'});
const source = shipped('packages/chat-client/src/staff-employer.ts');
const js = Buffer.from(stripTypeScriptTypes(source)).toString('base64');
const {createStaffEmployerReader} = await import('data:text/javascript;base64,' + js);

// Restore only the three admission routines in this fixture, keeping the plural directory,
// the singular ambiguity guard, membership rows and audit history in place.
function legacyWriter(file, name) {
  const sql = shipped('supabase/migrations/' + file);
  const pattern = new RegExp('^create (?:or replace )?function private\\.' + name +
    '\\([\\s\\S]*?^end\\s*\\$\\$;', 'gm');
  const matches = sql.match(pattern);
  assert.equal(matches?.length, 1, name);
  return matches[0].replace(/^create function/, 'create or replace function');
}

const db = await startLocalPostgres('staff-legacy-reader');
try {
  const {as, setup} = fixtureDatabase(db);
  await setup({approveSouth: false});
  async function readLegacy(subject, expectError = false) {
    const raw = await as(subject, 'select public.my_connect_staff_employer()', expectError ? 'P0001' : undefined);
    const sqlState = expectError ? raw.match(/\bERROR:\s+([0-9A-Z]{5}):/)?.[1] : undefined;
    if (expectError) assert.equal(sqlState, 'P0001');
    const reply = expectError ? {data:null, error:{code:sqlState}} : {data:JSON.parse(raw), error:null};
    const reader = createStaffEmployerReader({
      rpc:async () => reply, current:() => true, timeoutMs:1000,
      schedule:(fn, ms) => { const timer = setTimeout(fn, ms); return () => clearTimeout(timer); },
    });
    try { return {wire:reply, decoded:await reader.read()}; } finally { reader.close(); }
  }
  const north = {wire:{data:{state:'active',company_id:A,name:'Oficina Norte',company_available:true},error:null},
    decoded:{ok:true,value:{state:'active',companyId:A,name:'Oficina Norte',companyAvailable:true}}};
  const ambiguous = {wire:{data:null,error:{code:'P0001'}}, decoded:{ok:false}};
  assert.deepEqual(await readLegacy(8), {wire:{data:{state:'none'},error:null},decoded:{ok:true,value:{state:'none'}}});
  assert.deepEqual(await readLegacy(2), north);
  await as(2, "select public.request_staff('" + B + "')");
  assert.deepEqual(await readLegacy(2), north);
  await as(6, "select public.approve_staff('" + B + "','" + actor(2) + "')");
  assert.deepEqual(await readLegacy(2, true), ambiguous);

  // A different employee, already in B, has an outstanding request for A at closure.
  await as(5, "select public.request_staff('" + A + "')");
  const invite = suffix => "select public.accept_staff_invite('60000000-0000-4000-8000-" +
    suffix.padStart(12,'0') + "','synthetic-invite-token-only-0000000001')";
  await as(8, invite('1'));
  const snapshot = async () => (await db.sql('snapshot', "select jsonb_build_array(" +
    "(select jsonb_agg(to_jsonb(m) order by user_id,company_id,role) from public.memberships m)," +
    "(select jsonb_agg(to_jsonb(e) order by id) from private.audit_events e))")).output.trim();
  async function checkDirectories() {
    const directory = JSON.parse(await as(2, 'select public.my_connect_memberships(null,null)'));
    assert.deepEqual(directory.items.filter(m => m.role === 'staff' && m.state === 'active')
      .map(m => m.company_id).sort(), [A,B]);
    for (const company of [A,B]) {
      const {items} = JSON.parse(await as(2, "select public.connect_staff_inbox('" + company + "',null)"));
      assert.equal(items.length, 2);
      assert.ok(items.every(row => row.company_id === company));
    }
  }
  await checkDirectories();
  const before = await snapshot();
  const foundation = '20261106200713_connect_foundation.sql';
  const readMigration = '20261109010823_connect_membership_read_homolog.sql';
  await db.sql('close-secondary-admissions', ['begin;', legacyWriter(readMigration,'request_staff'),
    legacyWriter(foundation,'approve_staff'), legacyWriter(foundation,'accept_staff_invite'), 'commit;'].join('\n'));
  await as(5, "select public.request_staff('" + A + "')", 'P0001');
  await as(1, "select public.approve_staff('" + A + "','" + actor(5) + "')", 'P0001');
  await as(8, invite('5'), 'P0001');
  assert.equal(await snapshot(), before);
  await checkDirectories();
  assert.deepEqual(await readLegacy(2, true), ambiguous);
  const gate = await db.sql('index-gate', "select count(*), to_regclass('public.staff_one_active_company') is null " +
    "from (select user_id from public.memberships where role='staff' and state='active' group by user_id having count(*)>1) d");
  assert.equal(gate.output.trim(),'1|t');
  console.log('PASS: 0.0.40 reader none/active/pending/ambiguous; scoped inboxes 2+2; ' +
    'secondary admissions closed, memberships/audit unchanged, one duplicate group, old index withheld.');
} finally {
  await db.stop();
}
