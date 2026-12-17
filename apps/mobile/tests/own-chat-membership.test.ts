import assert from 'node:assert/strict';
import test from 'node:test';
import {createMembershipHost, type MembershipLease} from '../src/membership-host.ts';
import {ownChatMembership} from '../src/own-chat-membership.ts';
import {staffRequestPolicy} from '../src/staff-request-policy.ts';

const id = (n: number) => '40000000-0000-4000-8000-' + String(n).padStart(12, '0');
const north = id(10), south = id(11), user = id(99);
const ownNorth = id(21), otherNorth = id(22), ownSouth = id(23);
const noop = () => {};
const company = (co: string) => ({company_id:co, name:co === north ? 'Norte' : 'Sul', address:'', phone:''});
const member = (co: string, role: string, state: string, conversation: string | null = null) =>
  ({...company(co), role, state, conversation_id:conversation});
const context = (companyId: string, conversationId: string, kind: 'patient'|'staff') =>
  ({companyId, companyName:company(companyId).name, conversationId, kind});

function fixture(plural: boolean) {
  const calls: string[] = [];
  const first = Array.from({length:9}, (_, i) => member(id(i + 1), 'manager', 'active'));
  first.push(member(north, 'patient', 'active', ownNorth));
  const second = [member(north,'staff','active'), member(south,'patient','active',ownSouth), member(south,'staff','revoked')];
  const lease: MembershipLease = {userId:user, sessionKey:'local-qa', close:noop,
    membership:async ({name,params}) => {
      calls.push(name);
      if (name === 'my_connect_memberships' && params.p_after_company === null)
        return {error:null,data:{items:first,has_more:true,next_cursor:{company_id:north,role:'patient'}}};
      let items;
      if (name === 'my_connect_memberships') items = second;
      else if (name === 'search_connect_companies') items = [company(south)];
      else if (name === 'connect_staff_inbox') {
        assert.equal(params.p_company,north);
        items = [{company_id:north, conversation_id:otherNorth, patient_id:id(88), display_name:'Outro cliente'}];
      } else throw Error('Unexpected operation: ' + name);
      return {error:null,data:{items,has_more:false,next_cursor:null}};
    }};
  const state = {status:'authenticated' as const,userId:user,companyId:null,companyLoading:false,error:null};
  const host = createMembershipHost({staffCompanies:plural?'directory-v1':undefined,
    auth:{snapshot:()=>state,currentLease:()=>lease,subscribe:()=>noop,signOut:async()=>{}},
    gate:{matches:l=>l===lease,subscribe:()=>noop},schedule:()=>noop,timeoutMs:3000});
  return {calls,host};
}

for (const plural of [false,true]) {
  test('own chat and revoked request stay scoped with plural directory '+(plural?'on':'off'),async()=>{
    const {host,calls}=fixture(plural);
    const restore=(co:string,cv:string,kind:'patient'|'staff')=>
      host.restoreConversation(context(co,cv,kind),()=>true,new AbortController().signal);
    try {
      await new Promise(resolve=>setImmediate(resolve));
      const first=host.snapshot();
      assert.equal(ownChatMembership(first.members,north,first.memberCursor),undefined);
      assert.equal(host.selectPatient(north),false);
      if (first.memberCursor) {
        assert.equal(staffRequestPolicy(first.members,true,south,{state:'none'}).allowed,false);
      }
      assert.equal(await restore(north,ownNorth,'patient'),'denied');
      assert.equal(host.snapshot().context,null);
      assert.equal(await restore(south,ownSouth,'patient'),'restored');
      assert.equal(host.snapshot().context?.conversationId,ownSouth);
      assert.equal(await host.reload(),true);
      if (host.snapshot().memberCursor) assert.equal(await host.moreMemberships(),true);
      assert.equal(host.selectPatient(north),false);
      assert.equal(host.selectPatient(south),true);
      assert.equal(await host.loadInbox(north),true);
      assert.equal(host.selectConversation(otherNorth),true);
      assert.equal(host.snapshot().context?.conversationId,otherNorth);
      assert.equal(await host.search('Sul'),true);
      const dir=host.snapshot();
      assert.equal(dir.results[0].companyId,south);
      const policy=staffRequestPolicy(dir.members,false,south,dir.staffEmployer,dir.staffCompanies);
      assert.equal(policy.reason,'revoked');
      assert.match(policy.message ?? '',/revogado/);
      assert.equal(await host.requestStaff(south),false);
      assert.equal(calls.includes('request_staff'),false);
    } finally {host.dispose();}
  });
}

test('manager resumes through Clientes with the current role, company and paginated conversation',async()=>{
  const calls:string[]=[];
  let role='manager', active=true, visible=true, own=false;
  const inboxRow=(n:number)=>({company_id:north,conversation_id:id(n),patient_id:own?user:id(88),display_name:'Cliente',last_message:null});
  const lease:MembershipLease={userId:user,sessionKey:'local-manager',close:noop,
    membership:async({name,params})=>{
      calls.push(name);
      if(name==='my_connect_memberships')return {error:null,data:{
        items:[member(north,role,active?'active':'revoked')],has_more:false,next_cursor:null}};
      assert.equal(name,'connect_staff_inbox_recent');
      assert.equal(params.p_company,north);
      if(params.p_after_id===null)return {error:null,data:{
        items:Array.from({length:10},(_,i)=>inboxRow(32-i)),has_more:true,
        next_cursor:{conversation_id:id(23),accepted_at:null}}};
      assert.equal(params.p_after_id,id(23));
      return {error:null,data:{items:visible?[inboxRow(22)]:[],has_more:false,next_cursor:null}};
    }};
  const state={status:'authenticated' as const,userId:user,companyId:null,companyLoading:false,error:null};
  const host=createMembershipHost({recentInbox:true,
    auth:{snapshot:()=>state,currentLease:()=>lease,subscribe:()=>noop,signOut:async()=>{}},
    gate:{matches:l=>l===lease,subscribe:()=>noop},schedule:()=>noop,timeoutMs:3000});
  const restore=(companyId=north)=>host.restoreConversation(
    {...context(companyId,otherNorth,'staff'),attendantRole:'manager'},()=>true,new AbortController().signal);
  try{
    await new Promise(resolve=>setImmediate(resolve));
    calls.length=0;
    active=false;
    assert.equal(await restore(),'denied');
    active=true;role='staff';
    assert.equal(await restore(),'denied');
    role='manager';
    assert.equal(await restore(south),'denied');
    assert.deepEqual(calls,Array(3).fill('my_connect_memberships'));
    visible=false;
    assert.equal(await restore(),'denied');
    visible=true;own=true;
    assert.equal(await restore(),'denied');
    assert.equal(host.snapshot().context,null);
    own=false;calls.length=0;
    assert.equal(await restore(),'restored');
    assert.deepEqual(calls,['my_connect_memberships','connect_staff_inbox_recent','connect_staff_inbox_recent']);
    assert.equal(host.snapshot().context?.attendantRole,'manager');
    assert.equal(host.snapshot().context?.conversationId,otherNorth);
    assert.equal(host.snapshot().context?.clientName,'Cliente');
  }finally{host.dispose();}
});
