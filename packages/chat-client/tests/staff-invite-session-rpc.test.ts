import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionRpcTransport} from '../src/session-rpc.ts';
import {createStaffInviteRpcAdapter,type StaffInviteCommand} from '../src/staff-invite-rpc.ts';
const projectUrl='https://abcdefghijklmnopqrst.supabase.co',publishableKey='sb_publishable_synthetic';
const user='10000000-0000-4000-8000-000000000001',id='20000000-0000-4000-8000-000000000001',company='30000000-0000-4000-8000-000000000001';
const token='0123456789abcdef'.repeat(4),expiry='2026-11-12T12:30:00.000Z';
const issue:StaffInviteCommand={name:'issue_staff_link_invite_v1',params:{p_request:id,p_company:company,p_token:token,p_expires:expiry}};
const receipt=()=>({invitation_id:id,company_id:company,expires_at:expiry,state:'ready',protocol:'staff-link-v1'});
const signal=()=>new AbortController().signal;
function setup(){
  const calls:{url:string;init:RequestInit}[]=[],timers=new Set<{fn:()=>void;ms:number}>();let now=1000;
  const port={run:async():Promise<Response>=>Response.json(receipt())};
  const transport=createSessionRpcTransport({projectUrl,publishableKey,now:()=>now,timeoutMs:200,
    schedule:(fn,ms)=>{const job={fn,ms};timers.add(job);return()=>{timers.delete(job);};},
    fetch:async(url,init)=>{calls.push({url:String(url),init:init!});return String(url).endsWith('/auth/v1/user')?Response.json({id:user,role:'authenticated'}):port.run();}});
  const bind=()=>transport.bindSession({userId:user,sessionKey:'synthetic-session',accessToken:'synthetic.jwt.only',expiresAt:5000});
  return{calls,port,transport,bind,advance:(value:number)=>{now=value;},fire:(ms:number)=>{for(const timer of [...timers])if(timer.ms===ms)timer.fn();}};
}
async function bound(s:ReturnType<typeof setup>){const result=await s.bind();assert(result.ok);return result.value;}

test('three invitation endpoints use verified bearer, public profile and projected fixed POST bodies',async()=>{
  const s=setup(),lease=await bound(s);
  const commands:StaffInviteCommand[]=[issue,{name:'accept_staff_link_invite_v1',params:{p_invite:id,p_token:token}},{name:'revoke_staff_link_invite_v1',params:{p_invite:id}}];
  for(const command of commands){
    await lease.staffInvites(command,signal());const call=s.calls.at(-1)!,headers=new Headers(call.init.headers);
    assert.equal(call.url,projectUrl+'/rest/v1/rpc/'+command.name);assert.equal(call.init.method,'POST');assert.deepEqual(JSON.parse(String(call.init.body)),command.params);
    assert.equal(headers.get('authorization'),'Bearer synthetic.jwt.only');assert.equal(headers.get('apikey'),publishableKey);
    assert.equal(headers.get('Content-Profile'),'public');assert.equal(headers.get('Accept-Profile'),'public');
    assert.equal(call.init.redirect,'error');assert.equal(call.init.credentials,'omit');
  }
  assert(!JSON.stringify(lease).includes('synthetic.jwt.only'));lease.close();
});

test('invalid endpoint/params/date cannot dispatch and unknown claims are never read',async()=>{
  const s=setup(),lease=await bound(s);
  for(const command of [{name:'../issue_staff_link_invite_v1',params:issue.params},{name:'private.issue_staff_link_invite_v1',params:issue.params},
    {name:'issue_staff_link_invite_v1',params:{...issue.params,p_expires:'2026-02-30T12:30:00.000Z'}},
    {name:'accept_staff_link_invite_v1',params:{p_invite:id,p_token:'bad'}},{name:'revoke_staff_link_invite_v1',params:{p_invite:'bad'}}]){
    await assert.rejects(lease.staffInvites(command as StaffInviteCommand,signal()),{message:'Session transport unavailable'});
  }
  assert.equal(s.calls.length,1);
  const extra={...issue.params,get role(){throw Error('Do not read');},get userId(){throw Error('Do not read');}};
  await lease.staffInvites({name:'issue_staff_link_invite_v1',params:extra} as StaffInviteCommand,signal());
  assert.deepEqual(JSON.parse(String(s.calls[1].init.body)),issue.params);lease.close();
});

test('mutable command/name/parameter getters are captured once before endpoint selection',async()=>{
  const s=setup(),lease=await bound(s),reads=new Map<string,number>();
  const once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);return reads.get(key)===1?value:'../other';};
  const params=Object.fromEntries(Object.entries(issue.params).map(([key,value])=>[key,value]));
  for(const [key,value] of Object.entries(issue.params))Object.defineProperty(params,key,{get:()=>once(key,value)});
  const command={get name(){return once('name','issue_staff_link_invite_v1');},get params(){return once('params',params);}};
  await lease.staffInvites(command as StaffInviteCommand,signal());
  assert.equal(s.calls[1].url,projectUrl+'/rest/v1/rpc/issue_staff_link_invite_v1');assert.deepEqual(JSON.parse(String(s.calls[1].init.body)),issue.params);
  assert([...reads.values()].every(value=>value===1));lease.close();
});

test('logout/rebinding/expiry never dispatch old leases as the newer session',async()=>{
  const s=setup(),old=await bound(s),next=await bound(s),before=s.calls.length;
  assert.deepEqual(await old.staffInvites(issue,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before);
  old.close();assert.equal((await next.staffInvites(issue,signal())).error,null);
  s.advance(5000);assert.deepEqual(await next.staffInvites(issue,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before+1);
});

test('timeout or logout after dispatch yields uncertain adapter ACK, with no automatic retry',async()=>{
  for(const mode of ['timeout','logout','expiry'] as const){
    const s=setup(),lease=await bound(s);let finish!:(value:Response)=>void;
    s.port.run=()=>new Promise(resolve=>{finish=resolve;});
    const adapter=createStaffInviteRpcAdapter({userId:lease.userId,sessionKey:lease.sessionKey,rpc:lease.staffInvites,current:()=>true});
    const pending=adapter.issue({requestId:id,companyId:company,token,expiresAt:expiry});await Promise.resolve();
    if(mode==='timeout')s.fire(200);else if(mode==='logout')s.transport.signOut();else{s.advance(5000);s.fire(4000);}
    assert.deepEqual(await pending,{ok:false,code:'UNCERTAIN'});finish(Response.json(receipt()));
    assert.equal(s.calls.length,2);adapter.close();lease.close();
  }
});

test('physical response budget, JSON/MIME/redirect guards preserve uncertain ACK without diagnostics',async()=>{
  for(const reply of [()=>new Response(' '.repeat(4097),{headers:{'content-type':'application/json','content-length':'2'}}),
    ()=>new Response('bad-json',{headers:{'content-type':'application/json'}}),()=>new Response('private',{headers:{'content-type':'text/plain'}}),
    ()=>Response.json({private:token},{status:500}),()=>{const r=Response.json(receipt());Object.defineProperty(r,'redirected',{value:true});return r;}]){
    const s=setup(),lease=await bound(s);s.port.run=async()=>reply();
    const adapter=createStaffInviteRpcAdapter({userId:lease.userId,sessionKey:lease.sessionKey,rpc:lease.staffInvites,current:()=>true});
    assert.deepEqual(await adapter.issue({requestId:id,companyId:company,token,expiresAt:expiry}),{ok:false,code:'UNCERTAIN'});
    assert.equal(s.calls.length,2);adapter.close();lease.close();
  }
});

test('pre-aborted calls never fetch and authorization denial invalidates the entire lease',async()=>{
  const s=setup(),lease=await bound(s),controller=new AbortController();controller.abort();
  await assert.rejects(lease.staffInvites(issue,controller.signal),{message:'Session transport unavailable'});assert.equal(s.calls.length,1);
  s.port.run=async()=>Response.json({message:token},{status:403});
  assert.deepEqual(await lease.staffInvites(issue,signal()),{data:null,error:{code:'42501'}});
  assert.deepEqual(await lease.staffInvites(issue,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,2);
});
