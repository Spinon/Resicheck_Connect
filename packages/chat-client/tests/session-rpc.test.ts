import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionRpcTransport } from '../src/session-rpc.ts';
import { createSupabaseSendAdapter } from '../src/supabase-send.ts';
import { createTextSendQueue } from '../src/text-send-queue.ts';
const url='https://ibdlvlwdzmsrbqadrudb.supabase.co'; // All fetches below are synthetic; never global fetch.
const key='sb_publishable_synthetic_only',user='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002',company='00000000-0000-4000-8000-000000000003',conversation='00000000-0000-4000-8000-000000000004';
const session=(token='synthetic-user-A',userId=user)=>({userId,accessToken:token,sessionKey:'local-session',expiresAt:5000});
const params={p_company:company,p_conversation:conversation,p_client_id:'intent-1',p_body:'  Oi 👩🏽‍⚕️\n'};
const row=()=>({id:'00000000-0000-4000-8000-000000000005',company_id:company,conversation_id:conversation,sender_id:user,sender_role:'patient',kind:'text',body:params.p_body,sequence:1,important:false,accepted_at:'2026-11-07T02:00:00Z'});
const auth=(id=user)=>Response.json({id,role:'authenticated',email:'synthetic@example.invalid',user_metadata:{role:'admin'},app_metadata:{private:'synthetic-private'}});
const deferred=()=>{let resolve!:(v:Response)=>void;return{promise:new Promise<Response>(r=>{resolve=r;}),resolve:(v:Response)=>resolve(v)};};
type Call={url:string;init:RequestInit};
function setup(handler:(call:Call)=>Promise<Response>|Response){let timestamp=1000;const jobs=new Set<{fn:()=>void;ms:number}>(),calls:Call[]=[];
  const schedule=(fn:()=>void,ms:number)=>{const job={fn,ms};jobs.add(job);return()=>{jobs.delete(job);};};
  const fetch:typeof globalThis.fetch=async(input,init)=>{const call={url:String(input),init:init!};calls.push(call);return handler(call);};
  const transport=createSessionRpcTransport({projectUrl:url,publishableKey:key,fetch,now:()=>timestamp,schedule,timeoutMs:200,maxPending:2});
  return{transport,calls,schedule,setTime:(n:number)=>{timestamp=n;},fire:(ms:number)=>{for(const j of [...jobs])if(j.ms===ms){jobs.delete(j);j.fn();}},timerCount:()=>jobs.size};
}
async function bind(s:ReturnType<typeof setup>,input=session()){const result=await s.transport.bindSession(input);assert(result.ok);return result.value;}
const signal=()=>new AbortController().signal;

test('verifies subject with pinned bearer before issuing RPC and keeps credentials outside returned lease',async()=>{
  const s=setup(c=>c.url.endsWith('/user')?auth():Response.json(row()));const lease=await bind(s);
  assert.deepEqual(s.calls.map(c=>c.url),[url+'/auth/v1/user']);assert.equal(lease.userId,user);assert(Object.isFrozen(lease));
  assert(!JSON.stringify(lease).includes('synthetic-user-A'));assert(!JSON.stringify(lease).includes('example.invalid'));
  const result=await lease.rpc('send_text',params,signal()) as {data:unknown;error:unknown};assert.equal(result.error,null);assert.deepEqual(result.data,row());
  const c=s.calls[1];assert.equal(c.url,url+'/rest/v1/rpc/send_text');assert.equal(c.init.method,'POST');assert.deepEqual(JSON.parse(c.init.body as string),params);
  for(const call of s.calls){const h=new Headers(call.init.headers);assert.equal(h.get('Authorization'),'Bearer synthetic-user-A');assert.equal(h.get('apikey'),key);assert.equal(call.init.redirect,'error');assert.equal(call.init.credentials,'omit');assert.equal(call.init.cache,'no-store');}
  s.transport.signOut();assert.equal(s.timerCount(),0);
});

test('wrong subject, privileged role, malformed Auth and denied Auth never mint an RPC lease',async()=>{
  for(const response of [auth(other),Response.json({id:user,role:'service_role'}),Response.json({user:{id:user}}),Response.json({message:'synthetic-private'},{status:401})]){
    const s=setup(()=>response);assert.deepEqual(await s.transport.bindSession(session()),{ok:false});assert.equal(s.calls.length,1);assert.equal(s.timerCount(),0);
  }
});

test('bad input expires or rejects without a network request and failed replacement invalidates prior lease',async()=>{
  const s=setup(()=>auth());const lease=await bind(s);
  for(const patch of [{expiresAt:1000},{expiresAt:NaN},{expiresAt:1000000000},{accessToken:'bad\nheader'},{accessToken:'sb_secret_synthetic_rejected'},{userId:'bad'},{sessionKey:''}])assert.deepEqual(await s.transport.bindSession({...session(),...patch}),{ok:false});
  assert.equal(s.calls.length,1);assert.deepEqual(await lease.rpc('send_text',params,signal()),{data:null,error:{code:'42501'}});
});

test('refresh pins a new token even for the same user; old handles cannot send or close the replacement',async()=>{
  const s=setup(c=>c.url.endsWith('/user')?auth():Response.json(row()));const input=session();const a=await bind(s,input);input.accessToken='synthetic-mutated';
  await a.rpc('send_text',params,signal());assert.equal(new Headers(s.calls.at(-1)!.init.headers).get('Authorization'),'Bearer synthetic-user-A');
  const b=await bind(s,session('synthetic-user-B'));a.close();assert.deepEqual(await a.rpc('send_text',params,signal()),{data:null,error:{code:'42501'}});
  await b.rpc('send_text',params,signal());assert.equal(new Headers(s.calls.at(-1)!.init.headers).get('Authorization'),'Bearer synthetic-user-B');
});

test('logout during Auth resolves without a lease even when injected fetch ignores abort',async()=>{
  const d=deferred(),s=setup(()=>d.promise);const pending=s.transport.bindSession(session());s.transport.signOut();
  assert.deepEqual(await pending,{ok:false});assert(s.calls[0].init.signal!.aborted);d.resolve(auth());await Promise.resolve();assert.equal(s.timerCount(),0);
});

test('switching account discards an old RPC response and never retries it using the new bearer',async()=>{
  const d=deferred();let authUser=user;const s=setup(c=>c.url.endsWith('/user')?auth(authUser):new Headers(c.init.headers).get('Authorization')==='Bearer synthetic-user-A'?d.promise:Response.json({...row(),sender_id:other}));
  const a=await bind(s),pending=a.rpc('send_text',params,signal());authUser=other;const b=await bind(s,session('synthetic-user-B',other));
  await assert.rejects(async()=>pending,{message:'Session transport unavailable'});d.resolve(Response.json(row()));await Promise.resolve();
  assert.equal((await b.rpc('send_text',params,signal()) as {data:{sender_id:string}}).data.sender_id,other);
  assert.equal(s.calls.filter(c=>c.url.includes('/rpc/')).length,2);
});

test('expiry cancels pending work and late data cannot revive it, including a clock check before dispatch',async()=>{
  const d=deferred(),s=setup(c=>c.url.endsWith('/user')?auth():d.promise);const lease=await bind(s);const p=lease.rpc('send_text',params,signal());
  s.setTime(5000);s.fire(4000);await assert.rejects(async()=>p,{message:'Session transport unavailable'});assert.equal(s.timerCount(),0);d.resolve(Response.json(row()));
  const t=setup(c=>c.url.endsWith('/user')?auth():Response.json(row()));const l=await bind(t);t.setTime(5000);assert.deepEqual(await l.rpc('send_text',params,signal()),{data:null,error:{code:'42501'}});assert.equal(t.calls.length,1);
});

test('caller abort, deadlines and bounded active work never leak raw transport errors',async()=>{
  const d=deferred(),s=setup(c=>c.url.endsWith('/user')?auth():d.promise);const lease=await bind(s);const ac=new AbortController();
  const a=lease.rpc('send_text',params,ac.signal),b=lease.rpc('send_text',params,signal());
  await assert.rejects(async()=>lease.rpc('send_text',params,signal()),{message:'Session transport unavailable'});
  ac.abort();await assert.rejects(async()=>a,{message:'Session transport unavailable'});s.fire(200);await assert.rejects(async()=>b,{message:'Session transport unavailable'});assert.equal(s.timerCount(),1);
  const t=setup(()=>{throw Error('synthetic-private');});assert.deepEqual(await t.transport.bindSession(session()),{ok:false});
});

test('redirects, wrong origin, wrong MIME, oversized/malformed UTF8 or JSON fail closed',async()=>{
  const redirected=Response.json(row());Object.defineProperty(redirected,'redirected',{value:true});
  const foreign=Response.json(row());Object.defineProperty(foreign,'url',{value:'https://elsewhere.invalid/rpc'});
  const cases=[redirected,foreign,new Response('synthetic-private'),new Response('{bad',{headers:{'content-type':'application/json'}}),new Response(new Uint8Array([255]),{headers:{'content-type':'application/json'}}),new Response('x'.repeat(512*1024+1),{headers:{'content-type':'application/json'}}),new Response('{}',{headers:{'content-type':'application/json','content-length':'9999999'}})];
  for(const response of cases){const s=setup(c=>c.url.endsWith('/user')?auth():response);const lease=await bind(s);await assert.rejects(async()=>lease.rpc('send_text',params,signal()),{message:'Session transport unavailable'});}
});

test('RPC error projection discards message/details and an Auth refusal disables further calls',async()=>{
  for(const status of [400,409,422]){const s=setup(c=>c.url.endsWith('/user')?auth():Response.json({code:'P0001',message:'synthetic-private',details:'synthetic-private'},{status}));const l=await bind(s);assert.deepEqual(await l.rpc('send_text',params,signal()),{data:null,error:{code:'P0001'}});}
  const s=setup(c=>c.url.endsWith('/user')?auth():Response.json({message:'synthetic-private'},{status:403}));const l=await bind(s);
  assert.deepEqual(await l.rpc('send_text',params,signal()),{data:null,error:{code:'42501'}});const count=s.calls.length;await l.rpc('send_text',params,signal());assert.equal(s.calls.length,count);
});

test('rate limiting maps to an explicit retry through the existing send adapter',async()=>{
  const s=setup(c=>c.url.endsWith('/user')?auth():new Response(null,{status:429})),lease=await bind(s);
  const adapter=createSupabaseSendAdapter({schedule:s.schedule,timeoutMs:300});const h=adapter.openContext({sessionKey:lease.sessionKey,userId:user,companyId:company,conversationId:conversation},lease.rpc);
  assert.deepEqual(await h.send({companyId:company,conversationId:conversation,clientMessageId:'intent-1',text:params.p_body}),{ok:false,code:'RETRY_LATER'});
});

test('only the configured HTTPS project, publishable key and fixed RPC surface are accepted',async()=>{
  for(const projectUrl of ['http://localhost','https://elsewhere.invalid','https://ibdlvlwdzmsrbqadrudb.supabase.co/','https://ibdlvlwdzmsrbqadrudb.supabase.co?x=1'])assert.throws(()=>createSessionRpcTransport({projectUrl,publishableKey:key,fetch:async()=>{throw Error('must not call');},now:()=>1000,schedule:()=>()=>{},timeoutMs:200}),{message:'Session transport unavailable'});
  const s=setup(c=>c.url.endsWith('/user')?auth():Response.json(row())),l=await bind(s);
  await assert.rejects(async()=>l.rpc('other' as 'send_text',params,signal()),{message:'Session transport unavailable'});assert.equal(s.calls.length,1);
  await assert.rejects(async()=>l.rpc('send_text',{...params,p_client_id:7} as unknown as typeof params,signal()),{message:'Session transport unavailable'});assert.equal(s.calls.length,1);
  let reads=0;await l.rpc('send_text',{...params,get p_body(){return ++reads===1?params.p_body:'changed';}},signal());assert.equal(reads,1);assert.equal(JSON.parse(s.calls.at(-1)!.init.body as string).p_body,params.p_body);
});

test('queue to adapter to pinned HTTP preserves one intent after an uncertain acknowledgement',async()=>{
  const lost=deferred(),posts:string[]=[];
  const s=setup(c=>{if(c.url.endsWith('/user'))return auth();posts.push(c.init.body as string);return posts.length===1?lost.promise:Response.json(row());});
  const lease=await bind(s),context={sessionKey:lease.sessionKey,userId:user,companyId:company,conversationId:conversation};
  const adapter=createSupabaseSendAdapter({schedule:s.schedule,timeoutMs:300}),port=adapter.openContext(context,lease.rpc);
  const queue=createTextSendQueue({transport:port.send,createId:()=>params.p_client_id,schedule:s.schedule,timeoutMs:1000}),handle=queue.openContext(context);
  assert(handle.enqueue(params.p_body).ok);const first=handle.send(params.p_client_id);s.fire(200);assert.equal(await first,'failed');
  assert.equal(handle.snapshot()[0].failure?.acceptanceUncertain,true);assert.equal(await handle.send(params.p_client_id),'accepted');assert.equal(posts[0],posts[1]);
  assert.equal(handle.snapshot()[0].receipt?.id,row().id);lost.resolve(Response.json({...row(),id:other}));await Promise.resolve();assert.equal(handle.snapshot()[0].receipt?.id,row().id);
  queue.signOut();adapter.signOut();s.transport.signOut();assert.equal(s.timerCount(),0);
});

test('an abort listener opening a replacement cannot revive the outer activation or cancel new work',async()=>{
  const old=deferred();let next!:ReturnType<ReturnType<typeof setup>['transport']['bindSession']>,s!:ReturnType<typeof setup>;
  s=setup(c=>{if(c.url.endsWith('/user'))return auth();c.init.signal!.addEventListener('abort',()=>{next=s.transport.bindSession(session('synthetic-user-B'));},{once:true});return old.promise;});
  const a=await bind(s),pending=a.rpc('send_text',params,signal());const outer=s.transport.bindSession(session('synthetic-user-C'));
  await assert.rejects(async()=>pending,{message:'Session transport unavailable'});assert.deepEqual(await outer,{ok:false});
  const b=await next;assert(b.ok);a.close();assert.equal(s.calls.filter(c=>c.url.endsWith('/user')).length,2);
  s.transport.signOut();assert.equal(s.timerCount(),0);old.resolve(Response.json(row()));
});

test('deadline cancels an incomplete response stream instead of waiting forever for JSON',async()=>{
  let canceled=false;
  const stalled=new Response(new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode('{'));},cancel(){canceled=true;}}),{headers:{'content-type':'application/json'}});
  const s=setup(c=>c.url.endsWith('/user')?auth():stalled),lease=await bind(s);const p=lease.rpc('send_text',params,signal());
  await Promise.resolve();await Promise.resolve();s.fire(200);
  await assert.rejects(async()=>p,{message:'Session transport unavailable'});assert(canceled);s.transport.signOut();assert.equal(s.timerCount(),0);
});
