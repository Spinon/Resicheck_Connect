import test from 'node:test';
import assert from 'node:assert/strict';
import {createTextSessionChannel} from '../../../packages/chat-client/src/text-session-channel.ts';
import {createMembershipAdminFetch} from '../src/membership-admin-http.ts';
import {AUTH_DIAGNOSTIC_ORIGIN as origin} from '../src/auth-diagnostic-http.ts';

test('feedback menu is opt-in and its fixed RPC follows the verified account lease',async()=>{
  const subject='e1370000-0000-4000-8000-000000000001',key='sb_publishable_synthetic';
  const json=(data:unknown)=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
  let reads=0;
  const legacy:typeof fetch=async url=>{
    assert.equal(url,origin+'/auth/v1/user');
    return json({id:subject,role:'authenticated'});
  };
  const network:typeof fetch=async(url,init)=>{
    assert.equal(url,origin+'/rest/v1/rpc/summary_connect_feedback_v1');
    assert.equal(new Headers(init?.headers).get('Cache-Control'),'no-store');
    reads++;return json(31);
  };
  for(const enabled of [false,true]){
    const channel=createTextSessionChannel({projectUrl:origin,publishableKey:key,enableFeedback:enabled,
      fetch:createMembershipAdminFetch(network,key,legacy,false,enabled),now:()=>1000,schedule:()=>()=>{},timeoutMs:1000});
    const result=await channel.bindSession({userId:subject,sessionKey:'qa',accessToken:'synthetic',expiresAt:90000});
    assert.ok(result.ok);
    const rpc=result.value.feedback;
    if(!enabled){assert.equal(rpc,undefined);channel.signOut();continue;}
    assert.ok(rpc);
    const query={name:'summary_connect_feedback_v1' as const,params:{}},signal=new AbortController().signal;
    assert.equal((await rpc(query,signal)).data,31);
    await assert.rejects(()=>rpc({...query,params:{actor:subject}},signal));
    channel.signOut();
    assert.ok((await rpc(query,signal)).error);
  }
  assert.equal(reads,1);
});
