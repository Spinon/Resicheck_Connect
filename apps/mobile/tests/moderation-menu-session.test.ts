import test from 'node:test';
import assert from 'node:assert/strict';
import {createTextSessionChannel} from '../../../packages/chat-client/src/text-session-channel.ts';
import {createMembershipAdminFetch} from '../src/membership-admin-http.ts';
import {AUTH_DIAGNOSTIC_ORIGIN as origin} from '../src/auth-diagnostic-http.ts';

test('moderation uses its own opt-in and the current authenticated lease',async()=>{
  const actor='c5110000-0000-4000-8000-000000000001', key='sb_publishable_synthetic';
  const paths:string[]=[];
  const json=(data:unknown)=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
  const auth:typeof fetch=async url=>{
    assert.equal(url,origin+'/auth/v1/user');
    return json({id:actor,role:'authenticated'});
  };
  const net:typeof fetch=async(url,init)=>{
    assert.equal(new Headers(init?.headers).get('Cache-Control'),'no-store');
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer synthetic');
    paths.push(String(url));
    return json(['company']);
  };
  for(const enabled of [false,true]){
    const channel=createTextSessionChannel({projectUrl:origin,publishableKey:key,enableMembershipAdmin:true,
      fetch:createMembershipAdminFetch(net,key,auth,true,false,enabled),now:()=>1000,schedule:()=>()=>{},timeoutMs:1000});
    const result=await channel.bindSession({userId:actor,sessionKey:'qa',accessToken:'synthetic',expiresAt:90000});
    assert.ok(result.ok);
    const rpc=result.value.membershipAdmin;
    assert.ok(rpc);
    const signal=new AbortController().signal, query={name:'connect_moderation_menu_v1' as const,params:{}};
    if(enabled)assert.deepEqual((await rpc(query,signal)).data,['company']);
    else await assert.rejects(()=>rpc(query,signal));
    await assert.rejects(()=>rpc({name:'review_connect_moderation_v1',params:{p_kind:'account',p_target:'invalid'}},signal));
    channel.signOut();assert.ok((await rpc(query,signal)).error);
  }
  assert.deepEqual(paths,[origin+'/rest/v1/rpc/connect_moderation_menu_v1']);
});

test('only an explicit moderation transaction refusal is safe to classify as refused',async()=>{
  const actor='c5110000-0000-4000-8000-000000000001',key='sb_publishable_synthetic';
  let status=400,code='P0001';
  const send:typeof fetch=async()=>Response.json({code},{status});
  const auth:typeof fetch=async()=>Response.json({id:actor,role:'authenticated'});
  const channel=createTextSessionChannel({projectUrl:origin,publishableKey:key,enableMembershipAdmin:true,
    fetch:createMembershipAdminFetch(send,key,auth,true,false,true),now:()=>1000,schedule:()=>()=>{},timeoutMs:1000});
  try{
    const session=await channel.bindSession({userId:actor,sessionKey:'qa',accessToken:'synthetic',expiresAt:90000});
    assert.ok(session.ok);
    const rpc=session.value.membershipAdmin;assert.ok(rpc);
    const decision={name:'confirm_connect_moderation_v1',params:{p_kind:'company',p_target:'c5110000-0000-4000-8000-000000000002',
      p_action:'ban',p_operation:'c5110000-0000-4000-8000-000000000003',p_expected_revision:'0',p_reason:'QA',
      p_confirmed:true,p_ends_at:null}} as const;
    const signal=new AbortController().signal;
    assert.equal((await rpc(decision,signal)).error?.code,'MODERATION_REFUSED');
    code='UNKNOWN';assert.equal((await rpc(decision,signal)).error?.code,'UNAVAILABLE');
    status=502;code='P0001';await assert.rejects(()=>rpc(decision,signal));
  }finally{channel.signOut();}
});
