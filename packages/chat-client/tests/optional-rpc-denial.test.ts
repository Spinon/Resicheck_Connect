import assert from 'node:assert/strict';
import test from 'node:test';
import {createSessionRpcTransport} from '../src/session-rpc.ts';

for (const [status, code, survives] of [
  [403,'42501',true], [401,'42501',false], [403,'unexpected',false], [403,'malformed',false],
] as const) {
  test(`optional menu: HTTP ${status} ${code}`, async () => {
    const id='11111111-1111-4111-8111-111111111111';
    const paths:string[]=[];
    const transport=createSessionRpcTransport({
      projectUrl:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',publishableKey:'sb_publishable_test',
      now:()=>1,schedule:()=>()=>{},timeoutMs:2000,enableMembershipAdmin:true,
      fetch:async(input)=>{
        const path=new URL(String(input)).pathname;
        paths.push(path);
        if(path==='/auth/v1/user')return Response.json({id,role:'authenticated'});
        if(path.endsWith('/admin_membership_menu_v1')){
          if(code==='malformed')return new Response('{',{status,headers:{'Content-Type':'application/json'}});
          return Response.json({code},{status});
        }
        return Response.json({state:'none'});
      },
    });
    const bound=await transport.bindSession({userId:id,sessionKey:'local',accessToken:'qa',expiresAt:10001});
    assert.ok(bound.ok);
    const signal=new AbortController().signal;
    try{await bound.value.membershipAdmin!({name:'admin_membership_menu_v1',params:{}},signal);}catch{}
    await bound.value.staffEmployer(signal);
    assert.equal(paths.includes('/rest/v1/rpc/my_connect_staff_employer'),survives);
    transport.signOut();
  });
}
