import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionRpcTransport} from '../src/session-rpc.ts';
import {createStaffInviteReviewRpcAdapter,type StaffInviteReviewCommand} from '../src/staff-invite-review-rpc.ts';
const projectUrl='https://abcdefghijklmnopqrst.supabase.co',publishableKey='sb_publishable_synthetic';
const user='10000000-0000-4000-8000-000000000001',otherUser='10000000-0000-4000-8000-000000000002',invite='20000000-0000-4000-8000-000000000001',company='30000000-0000-4000-8000-000000000001';
const token='0123456789abcdef'.repeat(4);
const previewCommand:StaffInviteReviewCommand={name:'preview_staff_link_invite_v1',params:{p_invite:invite,p_token:token}};
const acceptCommand:StaffInviteReviewCommand={name:'accept_staff_link_invite_v2',params:{p_invite:invite,p_token:token,p_expected_company:company}};
const preview=()=>({invitation_id:invite,company_id:company,company_name:'Empresa fictícia',expires_at:'2026-11-12T12:30:00+00:00',recipient_policy:'first-active-bearer-local-proposal',protocol:'staff-link-v2'});
const accepted=()=>({invitation_id:invite,company_id:company,staff_state:'active',protocol:'staff-link-v2'});
const signal=()=>new AbortController().signal;
function setup(){
  const calls:{url:string;init:RequestInit}[]=[],timers=new Set<{fn:()=>void;ms:number}>();let now=1000,authUser=user;
  const port={run:async(url:string):Promise<Response>=>Response.json(url.endsWith('/preview_staff_link_invite_v1')?preview():accepted())};
  const transport=createSessionRpcTransport({projectUrl,publishableKey,now:()=>now,timeoutMs:200,
    schedule:(fn,ms)=>{const job={fn,ms};timers.add(job);return()=>{timers.delete(job);};},
    fetch:async(url,init)=>{calls.push({url:String(url),init:init!});return String(url).endsWith('/auth/v1/user')?Response.json({id:authUser,role:'authenticated'}):port.run(String(url));}});
  const bind=async(id=user)=>{authUser=id;const result=await transport.bindSession({userId:id,sessionKey:'synthetic-'+id,accessToken:'synthetic.jwt.'+id,expiresAt:5000});assert(result.ok);return result.value;};
  return{calls,port,transport,bind,advance:(value:number)=>{now=value;},fire:(ms:number)=>{for(const timer of [...timers])if(timer.ms===ms)timer.fn();}};
}

test('review endpoints are fixed public POSTs under the verified bearer and project only protocol parameters',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [previewCommand,acceptCommand]){
    const extra={...command.params,get userId(){throw Error('Do not read authority');},get role(){throw Error('Do not read role');}};
    await lease.staffInviteReview({name:command.name,params:extra} as StaffInviteReviewCommand,signal());
    const call=s.calls.at(-1)!,headers=new Headers(call.init.headers);
    assert.equal(call.url,projectUrl+'/rest/v1/rpc/'+command.name);assert.equal(call.init.method,'POST');assert.deepEqual(JSON.parse(String(call.init.body)),command.params);
    assert.equal(headers.get('Authorization'),'Bearer synthetic.jwt.'+user);assert.equal(headers.get('apikey'),publishableKey);
    assert.equal(headers.get('Content-Profile'),'public');assert.equal(headers.get('Accept-Profile'),'public');
    assert.equal(call.init.redirect,'error');assert.equal(call.init.credentials,'omit');assert.equal(call.init.cache,'no-store');
  }
  lease.close();
});

test('unknown/legacy paths, missing expected company and malformed values never dispatch',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [{name:'accept_staff_link_invite_v1',params:previewCommand.params},
    {name:'../accept_staff_link_invite_v2',params:acceptCommand.params},{name:'private.preview_staff_link_invite_v1',params:previewCommand.params},
    {name:'accept_staff_link_invite_v2',params:previewCommand.params},
    {name:'accept_staff_link_invite_v2',params:{...acceptCommand.params,p_expected_company:null}},
    {name:'preview_staff_link_invite_v1',params:{p_invite:'bad',p_token:token}},
    {name:'preview_staff_link_invite_v1',params:{p_invite:invite,p_token:token.toUpperCase()}}]){
    await assert.rejects(lease.staffInviteReview(command as StaffInviteReviewCommand,signal()),{message:'Session transport unavailable'});
  }
  assert.equal(s.calls.length,1);lease.close();
});

test('command and parameter getters cannot mutate endpoint or values after validation',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [previewCommand,acceptCommand]){
    const reads=new Map<string,number>(),once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);return reads.get(key)===1?value:'../untrusted';};
    const params=Object.fromEntries(Object.entries(command.params));
    for(const [key,value] of Object.entries(command.params))Object.defineProperty(params,key,{get:()=>once(key,value)});
    const mutable={get name(){return once('name',command.name);},get params(){return once('params',params);}};
    await lease.staffInviteReview(mutable as StaffInviteReviewCommand,signal());
    assert.equal(s.calls.at(-1)!.url,projectUrl+'/rest/v1/rpc/'+command.name);assert.deepEqual(JSON.parse(String(s.calls.at(-1)!.init.body)),command.params);
    assert([...reads.values()].every(n=>n===1));
  }
  lease.close();
});

test('rebinding isolates old/new leases and a stale close cannot invalidate the new account',async()=>{
  const s=setup(),old=await s.bind(),next=await s.bind(otherUser),before=s.calls.length;
  assert.deepEqual(await old.staffInviteReview(acceptCommand,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before);
  old.close();await next.staffInviteReview(previewCommand,signal());
  assert.equal(new Headers(s.calls.at(-1)!.init.headers).get('Authorization'),'Bearer synthetic.jwt.'+otherUser);
  s.advance(5000);assert.deepEqual(await next.staffInviteReview(previewCommand,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before+1);
});

test('abort/timeout/logout/expiry suppress late HTTP; preview unavailable and acceptance uncertain',async()=>{
  for(const write of [false,true])for(const mode of ['abort','timeout','logout','expiry'] as const){
    const s=setup(),lease=await s.bind();let finish!:(r:Response)=>void;
    s.port.run=()=>new Promise(resolve=>{finish=resolve;});
    const adapter=createStaffInviteReviewRpcAdapter({userId:lease.userId,sessionKey:lease.sessionKey,rpc:lease.staffInviteReview,current:()=>true}),controller=new AbortController();
    const pending=write?adapter.accept(invite,token,company,controller.signal):adapter.preview(invite,token,controller.signal);await Promise.resolve();
    if(mode==='abort')controller.abort();else if(mode==='timeout')s.fire(200);else if(mode==='logout')s.transport.signOut();else{s.advance(5000);s.fire(4000);}
    assert.deepEqual(await pending,{ok:false,code:write?'UNCERTAIN':'UNAVAILABLE'});finish(Response.json(write?accepted():preview()));
    assert.equal(s.calls.length,2);assert(!s.calls.some(c=>c.url.endsWith('/accept_staff_link_invite_v1')));adapter.close();lease.close();
  }
});

test('bounded body, malformed HTTP and mismatched DTO cannot become a preview or confirmed acceptance',async()=>{
  for(const response of [()=>new Response(' '.repeat(4097),{headers:{'content-type':'application/json','content-length':'2'}}),
    ()=>new Response('bad-json',{headers:{'content-type':'application/json'}}),()=>new Response(token,{headers:{'content-type':'text/plain'}}),
    ()=>Response.json({private:token},{status:500}),()=>{const r=Response.json(preview());Object.defineProperty(r,'redirected',{value:true});return r;},
    ()=>Response.json({...preview(),token})]){
    const s=setup(),lease=await s.bind();s.port.run=async()=>response();
    const adapter=createStaffInviteReviewRpcAdapter({userId:lease.userId,sessionKey:lease.sessionKey,rpc:lease.staffInviteReview,current:()=>true});
    assert.deepEqual(await adapter.preview(invite,token),{ok:false,code:'UNAVAILABLE'});
    assert.deepEqual(await adapter.accept(invite,token,company),{ok:false,code:'UNCERTAIN'});
    assert.equal(s.calls.length,3);adapter.close();lease.close();
  }
});

test('pre-abort never fetches and HTTP auth denial invalidates both reviewed and legacy surfaces',async()=>{
  const s=setup(),lease=await s.bind(),controller=new AbortController();controller.abort();
  await assert.rejects(lease.staffInviteReview(previewCommand,controller.signal),{message:'Session transport unavailable'});assert.equal(s.calls.length,1);
  s.port.run=async()=>Response.json({message:token},{status:403});assert.deepEqual(await lease.staffInviteReview(previewCommand,signal()),{data:null,error:{code:'42501'}});
  assert.deepEqual(await lease.staffInviteReview(acceptCommand,signal()),{data:null,error:{code:'42501'}});
  assert.deepEqual(await lease.staffInvites({name:'accept_staff_link_invite_v1',params:previewCommand.params},signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,2);
});

test('reviewed wire never falls back to legacy accept when v2 is absent',async()=>{
  const s=setup(),lease=await s.bind();s.port.run=async()=>Response.json({message:token},{status:404});
  const adapter=createStaffInviteReviewRpcAdapter({userId:lease.userId,sessionKey:lease.sessionKey,rpc:lease.staffInviteReview,current:()=>true});
  assert.deepEqual(await adapter.accept(invite,token,company),{ok:false,code:'UNCERTAIN'});
  assert.deepEqual(s.calls.map(c=>c.url),[projectUrl+'/auth/v1/user',projectUrl+'/rest/v1/rpc/accept_staff_link_invite_v2']);adapter.close();lease.close();
});
