import test from 'node:test';
import assert from 'node:assert/strict';
import type {OwnMembership, MemberRole} from '../../../packages/chat-client/src/membership-directory.ts';
import {patientCompanyPreference} from '../src/patient-company-preference.ts';
import {hasAlternativeRole, resolveActiveExperience as resolve} from '../src/active-experience.ts';

const id = (n: number) => '40000000-0000-4000-8000-' + String(n).padStart(12, '0');
const user = id(99);
function member(n: number, role: MemberRole): OwnMembership {
  return {companyId: id(n), name: 'Empresa ' + n, role, state: 'active', address: '', phone: '',
    conversationId: role === 'patient' ? id(10 + n) : null};
}
function directory(...members: OwnMembership[]) {
  return {stage: 'ready' as const, busy: false, directoryLoaded: true, memberCursor: null,
    patientDefault: null as string | null, members};
}
function current(result: ReturnType<typeof resolve>) {
  assert.equal(result.state, 'active');
  return result.experience;
}
const client = member(1, 'patient'), other = member(2, 'patient'), manager = member(1, 'manager'), staff = member(2, 'staff');

test('one staff or manager opens directly, mixed roles require a choice even with a client default', () => {
  for (const m of [staff, manager]) {
    assert.deepEqual(current(resolve(user, directory(m), false)),
      {accountId: user, role: m.role, companyId: m.companyId, companyName: m.name});
  }
  const result = resolve(user, {...directory(client, staff), patientDefault: client.companyId}, false);
  assert.equal(result.state, 'choose');
  assert.deepEqual(result.choices.map(c => [c.role, c.companyId]), [['patient', client.companyId], ['staff', staff.companyId]]);
});

test('uses the account’s existing validated patient preference without silently replacing a revoked one', () => {
  const data = new Map<string,string>();
  const store = {read: (k: string) => data.get(k) ?? null, write: (k: string, v: string) => { data.set(k,v); }};
  for (const rows of [[client], [client, other]]) {
    const d = {...directory(...rows), patientDefault: patientCompanyPreference(store, user, rows, true)};
    assert.equal(current(resolve(user, d, false)).companyId, client.companyId);
  }
  const remaining = [{...client, state: 'revoked' as const}, other];
  const preferred = patientCompanyPreference(store, user, remaining, true);
  assert.equal(preferred, null);
  assert.equal(resolve(user, {...directory(...remaining), patientDefault: preferred}, false).state, 'choose');
});

test('restores only the same account, company and active role, with fresh presentation data', () => {
  const previous = current(resolve(user, directory(manager), false));
  const renamed = {...manager, name: 'Novo nome'};
  assert.equal(current(resolve(user, directory(renamed, staff), false, previous)).companyName, renamed.name);
  assert.equal(resolve(id(98), directory(renamed, staff), false, previous).state, 'choose');
  assert.equal(resolve(user, directory({...manager, state: 'revoked'}, staff), false, previous).state, 'choose');
  assert.equal(resolve(user, directory({...manager, role: 'staff'}), false, previous).state, 'choose');
});

test('an account without active links has only linking and settings; a confirmed global admin has no company', () => {
  const none = directory({...staff, state:'pending'}, {...manager, state:'revoked'});
  assert.deepEqual(resolve(user, none, false), {state: 'unlinked', destinations:['search','settings']});
  const admin = current(resolve(user, none, true));
  assert.deepEqual(admin, {accountId:user, role:'platform-admin', companyId:null, companyName:null});
  assert.deepEqual(current(resolve(user, {...none,stage:'registration'}, true)), admin);
  assert.equal(resolve(user, directory(manager), true).state, 'choose');
  assert.equal(resolve(user, directory(manager), false, admin).state, 'choose');
});

test('incomplete or stale input cannot restore or infer a context; conflicting staff links are not enabled', () => {
  const d = directory(manager);
  const previous = current(resolve(user, d, false));
  for (const state of [{...d, busy:true}, {...d, directoryLoaded:false}, {...d, stage:'paused' as const},
    {...d, stage:'unavailable' as const}, {...d, stage:'signed-out' as const},
    {...d, memberCursor:{companyId:manager.companyId, role:manager.role}}]) {
    assert.equal(resolve(user,state,true,previous).state,'unavailable');
  }
  assert.equal(resolve(null,d,true,previous).state,'unavailable');
  assert.equal(resolve(user,d,null,previous).state,'unavailable');
  assert.equal(resolve(user,directory(staff,member(5,'staff')),false).state,'unavailable');
});

test('return to the chooser revalidates even a sole remaining role before entering it', () => {
  const d = {...directory(client), patientDefault:client.companyId};
  const result = resolve(user, d, false, undefined, true);
  assert.equal(result.state, 'choose');
  assert.deepEqual(result.choices.map(c => c.role), ['patient']);
  assert.equal(resolve(user, d, false, result.choices[0], true).state, 'active');
  assert.equal(resolve(user, directory(), false, undefined, true).state, 'unlinked');
  assert.equal(resolve(user, {...d, busy:true}, false, undefined, true).state, 'unavailable');
});

test('role switch requires distinct current roles, including confirmed global admin', () => {
  assert.equal(hasAlternativeRole(user,directory(client,other),false),false);
  assert.equal(hasAlternativeRole(user,directory(client,{...staff,state:'revoked'}),false),false);
  assert.equal(hasAlternativeRole(user,directory(),true),false);
  assert.equal(hasAlternativeRole(user,directory(client),true),true);
  assert.equal(hasAlternativeRole(user,directory(staff,client),false),true);
  assert.equal(hasAlternativeRole(user,{...directory(client),directoryLoaded:false},true),false);
});
