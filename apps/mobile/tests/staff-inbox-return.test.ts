import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {createConnectedNavigation} from '../src/connected-navigation.ts';
import {createMembershipHost, type MembershipLease} from '../src/membership-host.ts';
import {createStaffInboxReturn} from '../src/staff-inbox-return.ts';

const id = (n: number) => '40000000-0000-4000-8000-' + String(n).padStart(12, '0');
const north = id(1), south = id(2), user = id(9);
const noop = () => {};

for (const outcome of ['active', 'logout', 'switch', 'revoked', 'previous-company-revoked'] as const) {
  test('Android inbox return after two focus losses: ' + outcome, async () => {
    let revokedCompany: string | null = null;
    let hold: Promise<void> | undefined;
    let release = noop;
    const requests: unknown[] = [];
    const lease: MembershipLease = {userId:user, sessionKey:'qa', close:noop,
      membership:async ({name, params}) => {
        let items;
        if (name === 'my_connect_memberships') {
          await hold;
          items = [north, south].map(company_id => ({company_id, name:company_id === north ? 'Norte' : 'Sul',
            address:'', phone:'', role:'staff', state:company_id === revokedCompany ? 'revoked' : 'active', conversation_id:null}));
        } else {
          assert.equal(name, 'connect_staff_inbox');
          requests.push(params.p_company);
          items = [{company_id:params.p_company, conversation_id:id(3), patient_id:id(4), display_name:'Cliente QA'}];
        }
        return {error:null, data:{items, has_more:false, next_cursor:null}};
      }};
    let owner: MembershipLease | null = lease;
    const signedIn = {status:'authenticated' as const, userId:user, companyId:null, companyLoading:false, error:null};
    const signedOut = {...signedIn, status:'signed-out' as const, userId:null};
    const auth = {snapshot:()=>owner ? signedIn : signedOut, currentLease:()=>owner, subscribe:()=>noop, signOut:async()=>{owner=null;}};
    const members = createMembershipHost({staffCompanies:'directory-v1', auth, gate:{matches:l=>l===owner, subscribe:()=>noop},
      schedule:()=>noop, timeoutMs:3000});
    const navigation = createConnectedNavigation(auth);
    const inbox = createStaffInboxReturn(members, ()=>({owner, route:navigation.snapshot(), atMemberships:true}));
    try {
      await settle();
      if (outcome === 'previous-company-revoked') {
        assert.ok(navigation.company('inbox', north));
        assert.ok(await members.loadInbox(north));
      }
      assert.ok(navigation.company('inbox', south));
      assert.ok(await members.loadInbox(south));
      assert.equal(members.snapshot().inbox.length, 1);
      requests.length = 0;
      inbox.capture();
      members.suspend();
      hold = new Promise<void>(resolve=>{release=resolve;});
      members.resume();
      await settle();
      assert.equal(members.snapshot().directoryLoaded, false);
      await inbox.resume();
      inbox.capture(); // Second blur while the first directory read is in flight.
      members.suspend();
      if (outcome === 'switch') assert.ok(navigation.company('inbox', north));
      if (outcome === 'logout') await auth.signOut();
      if (outcome === 'revoked') revokedCompany = south;
      if (outcome === 'previous-company-revoked') revokedCompany = north;
      members.resume();
      await inbox.resume();
      assert.deepEqual(requests, []);
      assert.deepEqual(members.snapshot().inbox, []);
      release();
      await settle();
      await inbox.resume();
      await inbox.resume();
      const restoreSouth = outcome === 'active' || outcome === 'previous-company-revoked';
      assert.deepEqual(requests, restoreSouth ? [south] : []);
      assert.equal(members.snapshot().inboxCompany, restoreSouth ? south : null);
      assert.equal(members.snapshot().inbox.length, restoreSouth ? 1 : 0);
      if (outcome === 'previous-company-revoked') {
        assert.equal(members.snapshot().members.find(m => m.companyId === north)?.state, 'revoked');
        assert.equal(navigation.snapshot().companyId, south);
        assert.ok(navigation.back());
        assert.equal(navigation.snapshot().screen, 'company');
        assert.equal(navigation.snapshot().companyId, south);
        assert.ok(navigation.back());
        assert.equal(navigation.snapshot().companyId, null);
        assert.deepEqual(requests, [south]);
      }
    } finally {release(); members.dispose(); navigation.dispose();}
  });
}
