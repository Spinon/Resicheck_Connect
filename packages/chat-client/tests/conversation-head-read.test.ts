import test from 'node:test';import assert from 'node:assert/strict';
import {createTextSessionChannel} from '../src/text-session-channel.ts';
const id=(n:number)=>'9a000000-0000-4000-8000-'+String(n).padStart(12,'0'),user=id(1),company=id(2),conversation=id(3);
const guard=()=>Response.json([{id:conversation,company_id:company,patient_id:user}]);
type Call={url:URL;init:RequestInit};
async function fixture(handler?:(call:Call)=>Response|Promise<Response>){
 let time=1000;const calls:Call[]=[],timers=new Set<{fn:()=>void;ms:number}>();const schedule=(fn:()=>void,ms:number)=>{const t={fn,ms};timers.add(t);return()=>{timers.delete(t);};};
 const channel=createTextSessionChannel({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_head_fixture',now:()=>time,schedule,timeoutMs:200,maxPending:2,fetch:async(input,init)=>{const call={url:new URL(String(input)),init:init!};calls.push(call);if(call.url.pathname==='/auth/v1/user')return Response.json({id:user,role:'authenticated'});return handler?handler(call):call.url.pathname.endsWith('/conversations')?guard():Response.json([{id:id(10),sequence:7}]);}});
 const bound=await channel.bindSession({userId:user,sessionKey:'head-fixture',accessToken:'fixture.only',expiresAt:100000});assert(bound.ok);const context=bound.value.openConversation(company,conversation)!;
 return{channel,context,lease:bound.value,calls,timers,fire:()=>{for(const t of [...timers])if(t.ms===200)t.fn();},setTime:(n:number)=>{time=n;},close:()=>{channel.signOut();assert.equal(timers.size,0);}};
}
test('head probe is exactly guard + bounded id/sequence GET + guard, never a content query',async()=>{
 const f=await fixture();try{assert.equal(typeof f.context.probeLatestHead,'function');assert.deepEqual(await f.context.probeLatestHead!(),{id:id(10),sequence:7});
 assert.deepEqual(f.calls.map(c=>c.url.pathname),['/auth/v1/user','/rest/v1/conversations','/rest/v1/messages','/rest/v1/conversations']);const call=f.calls[2];assert.equal(call.init.method,'GET');assert.equal(call.init.body,undefined);assert.deepEqual([...call.url.searchParams],[['select','id,sequence'],['company_id','eq.'+company],['conversation_id','eq.'+conversation],['order','sequence.desc'],['limit','1']]);assert.equal(new Headers(call.init.headers).get('authorization'),'Bearer fixture.only');assert.equal(call.init.redirect,'error');assert.equal(call.init.cache,'no-store');
 }finally{f.close();}
});

test('empty authorized head is null and numeric string sequence is normalized safely',async()=>{
 for(const value of [[],[{id:id(10),sequence:'9007199254740991'}]]){const f=await fixture(c=>c.url.pathname.endsWith('/conversations')?guard():Response.json(value));try{const head=await f.context.probeLatestHead!();assert.deepEqual(head,value.length?{id:id(10),sequence:Number.MAX_SAFE_INTEGER}:null);assert(f.context.active());if(head)assert(Object.isFrozen(head));}finally{f.close();}}
});
test('malformed, excessive, noncanonical and content-bearing head replies retire the context without leaking diagnostics',async()=>{
 const bad=[null,{},[{},{}],[{id:id(10),sequence:0}],[{id:id(10),sequence:-1}],[{id:id(10),sequence:1.5}],[{id:id(10),sequence:'01'}],[{id:id(10),sequence:'9007199254740992'}],[{id:'private diagnostic',sequence:1}],[{id:id(10),sequence:1,body:'PRIVATE_CONTENT'}]];
 for(const value of bad){const f=await fixture(c=>c.url.pathname.endsWith('/conversations')?guard():Response.json(value));try{await assert.rejects(f.context.probeLatestHead!(),{message:'Text channel unavailable'});assert(!f.context.active());const before=f.calls.length;await assert.rejects(f.context.probeLatestHead!());assert.equal(f.calls.length,before);}finally{f.close();}}
});
test('both pre-existing denial and changed post-guard patient retire only the conversation while Auth lease survives',async()=>{
 for(const mode of ['pre','post','changed']){let guards=0;const f=await fixture(c=>{if(c.url.pathname.endsWith('/messages'))return Response.json([{id:id(10),sequence:2}]);guards++;return mode==='pre'||mode==='post'&&guards===2?Response.json([]):mode==='changed'&&guards===2?Response.json([{id:conversation,company_id:company,patient_id:id(50)}]):guard();});try{await assert.rejects(f.context.probeLatestHead!());assert(!f.context.active());assert.equal(f.calls.filter(c=>c.url.pathname.endsWith('/messages')).length,mode==='pre'?0:1);assert(f.lease.openConversation(id(60),id(61)));}finally{f.close();}}
});
test('body budget is 512 bytes and bad media/network/redirect responses fail closed',async()=>{
 for(const response of [()=>new Response(' '.repeat(513),{headers:{'content-type':'application/json'}}),()=>new Response('[]',{headers:{'content-type':'text/plain'}}),()=>Response.json([], {status:500}),()=>{throw Error('Private native network detail');}]){const f=await fixture(c=>c.url.pathname.endsWith('/conversations')?guard():response());try{await assert.rejects(f.context.probeLatestHead!(),{message:'Text channel unavailable'});assert(!f.context.active());}finally{f.close();}}
});
test('pre-abort dispatches nothing; concurrent duplicate cannot add I/O; stalled raw fetch cannot retry after timeout',async()=>{
 let release!:(r:Response)=>void;const f=await fixture(c=>c.url.pathname.endsWith('/conversations')?guard():new Promise<Response>(r=>{release=r;}));try{
 const cancelled=new AbortController();cancelled.abort();await assert.rejects(f.context.probeLatestHead!(cancelled.signal));assert.equal(f.calls.length,1);assert(f.context.active());
 const pending=f.context.probeLatestHead!();while(!release)await new Promise(r=>setImmediate(r));const before=f.calls.length;await assert.rejects(f.context.probeLatestHead!());assert.equal(f.calls.length,before);f.fire();await assert.rejects(pending);assert(!f.context.active());await assert.rejects(f.context.probeLatestHead!());assert.equal(f.calls.length,before);release(Response.json([{id:id(10),sequence:2}]));await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,before);
 }finally{release?.(Response.json([]));f.close();}
});
test('late head from a closed context cannot close or publish into its replacement',async()=>{
 let release!:(r:Response)=>void;const f=await fixture(c=>c.url.pathname.endsWith('/conversations')?guard():new Promise<Response>(r=>{release=r;}));try{const pending=f.context.probeLatestHead!();const rejected=assert.rejects(pending);while(!release)await new Promise(r=>setImmediate(r));const fresh=f.lease.openConversation(id(60),id(61))!;assert(fresh.active());release(Response.json([{id:id(10),sequence:90}]));await rejected;assert(fresh.active());}finally{release?.(Response.json([]));f.close();}
});

test('non-cooperative GETs stay bounded across repeated contexts and session replacement until raw I/O settles',async()=>{
 const releases:((r:Response)=>void)[]=[];const f=await fixture(()=>new Promise<Response>(r=>{releases.push(r);}));try{
  for(let n=0;n<3;n++){const context=f.lease.openConversation(company,id(80+n))!;const rejected=assert.rejects(context.probeLatestHead!());await new Promise(r=>setImmediate(r));context.close();await rejected;}
  assert.equal(releases.length,2,'Raw GET admission must survive context.close and frontend Promise.race settlement');
  f.channel.signOut();const rebound=await f.channel.bindSession({userId:user,sessionKey:'replacement',accessToken:'fixture.replacement',expiresAt:100000});assert(rebound.ok);const replacement=rebound.value.openConversation(company,conversation)!;await assert.rejects(replacement.probeLatestHead!());assert.equal(releases.length,2,'A new Auth lease must not reset outstanding raw GET capacity');
  releases[0](Response.json([]));await new Promise(r=>setImmediate(r));const next=rebound.value.openConversation(company,id(90))!;const rejected=assert.rejects(next.probeLatestHead!());await new Promise(r=>setImmediate(r));assert.equal(releases.length,3,'Settled raw I/O returns exactly one slot');next.close();await rejected;
 }finally{for(const release of releases)release(Response.json([]));await new Promise(r=>setImmediate(r));f.close();}
});

test('non-cooperative response readers also retain the global GET slot after frontend cancellation',async()=>{
 const releases:((part:ReadableStreamReadResult<Uint8Array>)=>void)[]=[];let dispatches=0;
 const f=await fixture(()=>{dispatches++;return {status:200,redirected:false,url:'',headers:new Headers({'content-type':'application/json'}),body:{getReader:()=>({read:()=>new Promise<ReadableStreamReadResult<Uint8Array>>(resolve=>{releases.push(resolve);}),cancel:()=>Promise.resolve(),releaseLock:()=>{}})}} as unknown as Response;});
 try{for(let n=0;n<3;n++){const c=f.lease.openConversation(company,id(120+n))!;const rejected=assert.rejects(c.probeLatestHead!());await new Promise(r=>setImmediate(r));c.close();await rejected;}assert.equal(dispatches,2);assert.equal(releases.length,2);}finally{for(const release of releases)release({done:true,value:undefined});await new Promise(r=>setImmediate(r));f.close();}
});
