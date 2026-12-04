import test from 'node:test';
import assert from 'node:assert/strict';
import {createMembershipHost, type MembershipLease} from '../src/membership-host.ts';
import {resolveActiveExperience} from '../src/active-experience.ts';
import {staffRequestPolicy} from '../src/staff-request-policy.ts';

const id = (n:number) => '40000000-0000-4000-8000-' + String(n).padStart(12,'0');
const user = id(99);
const noop = () => {};
function fixture(plural:boolean, failSecond=false) {
  const calls:string[] = [];
  const row=(n:number) => ({company_id:id(n),name:'Empresa '+n,address:'',phone:'',role:'staff',
    state:n===1||n===11?'active':'pending',conversation_id:null});
  const lease:MembershipLease={userId:user,sessionKey:'local-test',close:noop,
    staffEmployer:async()=>{calls.push('singular');return {data:null,error:null};},
    membership:async({name,params})=>{
      assert.equal(name,'my_connect_memberships');
      const second=params.p_after_company!==null;
      calls.push(second?'second':'first');
      if(second && failSecond)return {data:null,error:{code:'42501'}};
      return {error:null,data:second?{items:[row(11)],has_more:false,next_cursor:null}:
        {items:Array.from({length:10},(_,i)=>row(i+1)),has_more:true,next_cursor:{company_id:id(10),role:'staff'}}};
    }};
  const state={status:'authenticated' as const,userId:user,companyId:null,companyLoading:false,error:null};
  const host=createMembershipHost({staffCompanies:plural?'directory-v1':undefined,
    auth:{snapshot:()=>state,currentLease:()=>lease,subscribe:()=>noop,signOut:async()=>{}},
    gate:{matches:l=>l===lease,subscribe:()=>noop},schedule:()=>noop,timeoutMs:3000});
  return {host,calls};
}
test('reads a complete scoped directory before offering active staff companies',async()=>{
  const {host,calls}=fixture(true);
  try {
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(calls,['first','second']);
    const d=host.snapshot(), selection=resolveActiveExperience(user,d,false);
    assert.equal(selection.state,'choose');
    assert.deepEqual(selection.choices.map(c=>c.companyId),[id(1),id(11)]);
    assert.equal(staffRequestPolicy(d.members,false,id(2),undefined,d.staffCompanies).reason,'pending');
    assert.equal(staffRequestPolicy(d.members,false,id(12),undefined,d.staffCompanies).allowed,true);
    assert.equal(await host.loadInbox(id(2)),false);
  } finally {host.dispose();}
});
test('a failed next page provides no usable partial directory',async()=>{
  const {host}=fixture(true,true);
  try {
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(host.snapshot().directoryLoaded,false);
    assert.equal(host.snapshot().members.length,0);
    assert.equal(resolveActiveExperience(user,host.snapshot(),false).state,'unavailable');
  } finally {host.dispose();}
});
test('default composition retains the singular lookup and manual pagination',async()=>{
  const {host,calls}=fixture(false);
  try {
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(calls.sort(),['first','singular']);
    assert.equal(host.snapshot().members.length,10);
    assert.notEqual(host.snapshot().memberCursor,null);
    await host.moreMemberships();
    assert.equal(resolveActiveExperience(user,host.snapshot(),false).state,'unavailable');
  } finally {host.dispose();}
});
