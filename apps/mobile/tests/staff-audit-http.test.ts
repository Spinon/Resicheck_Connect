import test from 'node:test';
import assert from 'node:assert/strict';
import {AUTH_DIAGNOSTIC_ORIGIN} from '../src/auth-diagnostic-http.ts';
import {createMembershipAdminFetch} from '../src/membership-admin-http.ts';
import {createMembershipAdminAdapter} from '../../../packages/chat-client/src/membership-admin.ts';
import {createSessionRpcTransport} from '../../../packages/chat-client/src/session-rpc.ts';

test('audit page uses only the enabled session POST and rejects extra response fields',async()=>{
  const user='ab030000-0000-4000-8000-000000000001', company='ab030000-0000-4000-8000-000000000002';
  const key='sb_publishable_fixture', now=Date.now(), requests:RequestInit[]=[];
  const signal=new AbortController().signal;
  let events:unknown[]=[];
  const json=(data:unknown)=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
  const wire=createMembershipAdminFetch(async(url,init)=>{
    assert.equal(url,AUTH_DIAGNOSTIC_ORIGIN+'/rest/v1/rpc/read_staff_audit_v1');
    assert.equal(init?.method,'POST'); assert.equal(init.credentials,'omit');
    assert.equal(new Headers(init.headers).get('cache-control'),'no-store');
    requests.push(init);
    return json({events,next:null});
  },key,async(url)=>{
    assert.equal(url,AUTH_DIAGNOSTIC_ORIGIN+'/auth/v1/user');
    return json({id:user,role:'authenticated'});
  },true);
  const transport=createSessionRpcTransport({projectUrl:AUTH_DIAGNOSTIC_ORIGIN,publishableKey:key,
    enableMembershipAdmin:true,fetch:wire,now:()=>now,timeoutMs:1000,schedule:()=>()=>{}});
  try {
    const lease=await transport.bindSession({userId:user,sessionKey:'fixture',accessToken:'fixture-access',expiresAt:now+60000});
    assert(lease.ok && lease.value.membershipAdmin);
    const adapter=createMembershipAdminAdapter({userId:user,rpc:lease.value.membershipAdmin,current:()=>true,now:()=>now});
    assert.deepEqual(await adapter.readStaffAudit(company,null,20,signal),{ok:true,value:{events:[],next:null}});
    assert.deepEqual(JSON.parse(String(requests[0].body)),{p_company:company,p_before:null,p_limit:20});
    assert.equal((await adapter.readStaffAudit(company,null,51,signal)).ok,false);
    assert.equal(requests.length,1);
    events=[{action:'staff-approved',before:'pending',after:'active',at:new Date(now).toISOString(),unexpected:'extra'}];
    assert.equal((await adapter.readStaffAudit(company,null,20,signal)).ok,false);
    adapter.close();
    assert.equal((await adapter.readStaffAudit(company,null,20,signal)).ok,false);
    assert.equal(requests.length,2);
  } finally {transport.signOut();}
});
