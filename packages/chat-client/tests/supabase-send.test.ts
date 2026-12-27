import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseSendAdapter, type SubjectBoundRpc } from '../src/supabase-send.ts';
import { createTextSendQueue } from '../src/text-send-queue.ts';
const user='00000000-0000-4000-8000-000000000001', company='00000000-0000-4000-8000-000000000002';
const conversation='00000000-0000-4000-8000-000000000003', message='00000000-0000-4000-8000-000000000004';
const other='00000000-0000-4000-8000-000000000005';
const context={sessionKey:'local-session',userId:user,companyId:company,conversationId:conversation};
const request={companyId:company,conversationId:conversation,clientMessageId:'intent-1',text:'  Ola\u0301 👩🏽‍⚕️\n'};
const row=()=>({id:message,company_id:company,conversation_id:conversation,sender_id:user,sender_role:'patient',sequence:'1',accepted_at:'2026-11-07T02:00:00.123456+00:00',kind:'text',body:request.text,important:false});
function clock(){const jobs=new Set<()=>void>();return{schedule:(fn:()=>void,_ms:number)=>{jobs.add(fn);return()=>{jobs.delete(fn);};},fire:()=>{for(const f of [...jobs])f();},count:()=>jobs.size};}
function setup(rpc:SubjectBoundRpc,maxPending=8){const time=clock(),adapter=createSupabaseSendAdapter({schedule:time.schedule,timeoutMs:500,maxPending});return{time,adapter,handle:adapter.openContext(context,rpc)};}
const deferred=()=>{let resolve!:(value:unknown)=>void;return{promise:new Promise<unknown>(r=>{resolve=r;}),resolve:(v:unknown)=>resolve(v)};};

test('RPC wire names and parameters preserve Unicode exactly and never send client authority',async()=>{
  const calls:unknown[]=[];
  const {handle,time}=setup(async(name,params,signal)=>{calls.push({name,params});assert.equal(signal.aborted,false);assert(Object.isFrozen(params));return{data:row(),error:null};});
  const result=await handle.send({...request,role:'admin',senderId:other,token:'synthetic-do-not-forward'} as typeof request);
  assert.deepEqual(calls,[{name:'send_text',params:{p_company:company,p_conversation:conversation,p_client_id:'intent-1',p_body:request.text}}]);
  assert.equal((result as {ok:boolean}).ok,true);assert.equal(time.count(),0);
});

test('one-row array or composite projects only safe DTO fields and converts timestamp/bigint without rounding sequence',async()=>{
  for(const data of [row(),[{...row(),debug:'synthetic-private',secret:'synthetic-private'}]]){
    const {handle}=setup(async()=>({data,error:null}));const result=await handle.send(request) as {ok:boolean;value:Record<string,unknown>};
    assert(result.ok);assert.equal(result.value.sequence,1);assert.equal(result.value.acceptedAt,Date.UTC(2026,10,7,2,0,0,123));
    assert.equal(result.value.text,request.text);assert(!JSON.stringify(result).includes('synthetic-private'));assert(Object.isFrozen(result));assert(Object.isFrozen(result.value));
  }
});

test('foreign or malformed row metadata never becomes an accepted receipt',async()=>{
  const patches=[{company_id:other},{conversation_id:other},{sender_id:other},{body:'foreign'},{kind:'audio'},{sender_role:'manager'},{important:'false'},{id:'broken'},{sequence:'9007199254740993'},{sequence:NaN},{sequence:0},{sequence:'01'},{accepted_at:'2026-02-30T02:00:00Z'},{accepted_at:'2026-11-07'},{accepted_at:'2026-11-07T02:00:00'}];
  for(const patch of patches){const {handle}=setup(async()=>({data:{...row(),...patch},error:null}));assert.deepEqual(await handle.send(request),{ok:false,code:'INVALID_RESPONSE'});}
  for(const data of [null,[],[row(),row()],{...row(),sequence:'-1'}]){const{handle}=setup(async()=>({data,error:null}));assert.deepEqual(await handle.send(request),{ok:false,code:'INVALID_RESPONSE'});}
});

test('errors are mapped by stable code only and never copy messages, hints or details',async()=>{
  for(const [code,expected] of [['P0001','UNAVAILABLE'],['42501','UNAVAILABLE'],['PGRST301','UNAVAILABLE'],['40001','RETRY_LATER'],['40P01','RETRY_LATER'],['unexpected','INVALID_RESPONSE']]){
    const{handle}=setup(async()=>({data:row(),error:{code,message:'synthetic-private',hint:'synthetic-private',details:'synthetic-private'}}));
    assert.deepEqual(await handle.send(request),{ok:false,code:expected});
  }
  const{handle}=setup(async()=>{throw new Error('synthetic-private');});
  await assert.rejects(handle.send(request),{message:'Transport unavailable'});
});

test('invalid routing, identifiers, controls and legacy SQL excess fail before RPC without trimming',async()=>{
  let calls=0;const{handle}=setup(async()=>{calls++;return{data:row(),error:null};});
  const cases=[{...request,companyId:other},{...request,conversationId:other},{...request,clientMessageId:'bad/id'},{...request,text:'\u0000'},{...request,text:' '},{...request,text:'a'.repeat(2001)},{...request,text:'👩🏽‍⚕️'.repeat(500)}];
  for(const value of cases)assert.deepEqual(await handle.send(value),{ok:false,code:'INVALID_INPUT'});
  assert.equal(calls,0);
});

test('captures routing and text so mutation during await cannot alter response matching',async()=>{
  const d=deferred(),{adapter}=setup(()=>d.promise);const mutableContext={...context};const h=adapter.openContext(mutableContext,()=>d.promise);const mutable={...request};
  const pending=h.send(mutable);mutable.text='changed';mutableContext.userId=other;mutableContext.companyId=other;
  d.resolve({data:row(),error:null});assert.equal((await pending as {ok:boolean}).ok,true);
  let reads=0;const{handle}=setup(async(_n,p)=>{assert.equal(p.p_body,request.text);return{data:row(),error:null};});
  assert.equal((await handle.send({...request,get text(){return ++reads===1?request.text:'\u0000';}}) as {ok:boolean}).ok,true);assert.equal(reads,1);
});

test('logout interrupts ignored abort and discards a late result; old handles cannot close new context',async()=>{
  const d=deferred();let signal!:AbortSignal;const{adapter,handle,time}=setup((_n,_p,s)=>{signal=s;return d.promise;});
  const pending=handle.send(request);adapter.signOut();assert(signal.aborted);assert.deepEqual(await pending,{ok:false,code:'UNAVAILABLE'});assert.equal(time.count(),0);
  let calls=0;const next=adapter.openContext(context,async()=>{calls++;return{data:row(),error:null};});handle.close();d.resolve({data:row(),error:null});
  assert.equal((await next.send(request) as {ok:boolean}).ok,true);assert.equal(calls,1);assert.deepEqual(await handle.send(request),{ok:false,code:'UNAVAILABLE'});
});

test('concurrency budget and deadline bound active jobs even if the port ignores abort',async()=>{
  const d=deferred();let calls=0,signal!:AbortSignal;const{handle,time}=setup((_n,_p,s)=>{calls++;signal=s;return d.promise;},1);
  const p=handle.send(request);assert.deepEqual(await handle.send(request),{ok:false,code:'RETRY_LATER'});assert.equal(calls,1);
  time.fire();await assert.rejects(p,{message:'Transport unavailable'});assert(signal.aborted);assert.equal(time.count(),0);
  const again=handle.send(request);assert.equal(calls,2);d.resolve({data:row(),error:null});assert.equal((await again as {ok:boolean}).ok,true);
});

test('real queue contract retries an uncertain RPC acknowledgement with exactly the same parameters and receipt',async()=>{
  const calls:unknown[]=[];const d=deferred();const a=setup(async(_n,p)=>{calls.push(p);return calls.length===1?d.promise:{data:row(),error:null};});
  const queueClock=clock(),q=createTextSendQueue({transport:a.handle.send,createId:()=>request.clientMessageId,schedule:queueClock.schedule,timeoutMs:1000});
  const h=q.openContext(context);assert(h.enqueue(request.text).ok);const first=h.send(request.clientMessageId);a.time.fire();assert.equal(await first,'failed');
  assert.equal(h.snapshot()[0].failure?.acceptanceUncertain,true);assert.equal(await h.send(request.clientMessageId),'accepted');
  assert.deepEqual(calls[0],calls[1]);assert.equal(h.snapshot()[0].receipt?.id,message);assert.equal(h.snapshot().length,1);
  d.resolve({data:{...row(),id:other},error:null});await Promise.resolve();assert.equal(h.snapshot()[0].receipt?.id,message);
});

test('hostile getters and missing envelopes never echo arbitrary error content',async()=>{
  for(const response of [{data:row()},null,{data:row(),get error(){throw new Error('synthetic-private');}}]){
    const{handle}=setup(async()=>response);try{const result=await handle.send(request);assert.equal((result as {ok:boolean}).ok,false);assert(!JSON.stringify(result).includes('synthetic-private'));}catch(e){assert.equal((e as Error).message,'Transport unavailable');}
  }
});

test('reentrant abort listener cannot activate two handles or cancel the newer context',async()=>{
  const time=clock(),adapter=createSupabaseSendAdapter({schedule:time.schedule,timeoutMs:500});
  let replacement!:ReturnType<typeof adapter.openContext>,replacementSend!:Promise<unknown>;
  const d=deferred(),first=adapter.openContext(context,(_n,_p,signal)=>{
    signal.addEventListener('abort',()=>{replacement=adapter.openContext(context,async()=>({data:row(),error:null}));replacementSend=replacement.send(request);});return d.promise;
  });
  const old=first.send(request),outer=adapter.openContext(context,async()=>{throw new Error('must not call');});
  assert.deepEqual(await old,{ok:false,code:'UNAVAILABLE'});assert.deepEqual(await outer.send(request),{ok:false,code:'UNAVAILABLE'});
  outer.close();assert.equal((await replacementSend as {ok:boolean}).ok,true);assert.equal((await replacement.send(request) as {ok:boolean}).ok,true);
});

test('session changes during row access or input access never release stale success or dispatch',async()=>{
  const time=clock(),adapter=createSupabaseSendAdapter({schedule:time.schedule,timeoutMs:500});let calls=0;
  const h=adapter.openContext(context,async()=>{calls++;return{error:null,get data(){adapter.signOut();return row();}};});
  assert.deepEqual(await h.send(request),{ok:false,code:'UNAVAILABLE'});assert.equal(calls,1);
  const next=adapter.openContext(context,async()=>{calls++;return{data:row(),error:null};});
  const input={...request,get text(){adapter.signOut();return request.text;}};
  assert.deepEqual(await next.send(input),{ok:false,code:'UNAVAILABLE'});assert.equal(calls,1);assert.equal(time.count(),0);
});

test('synchronous timeout and throwing timer cleanup do not strand work or dispatch expired RPC',async()=>{
  let calls=0;const a=createSupabaseSendAdapter({timeoutMs:1,schedule:fn=>{fn();return()=>{throw new Error('synthetic-private');};}});
  const h=a.openContext(context,async()=>{calls++;return{data:row(),error:null};});
  await assert.rejects(h.send(request),{message:'Transport unavailable'});assert.equal(calls,0);
  const b=createSupabaseSendAdapter({timeoutMs:1,schedule:()=>{throw new Error('synthetic-private');}});
  await assert.rejects(b.openContext(context,async()=>{calls++;return{};}).send(request),{message:'Transport unavailable'});assert.equal(calls,0);
});

test('actual PostgREST timestamp offsets share strict history calendar validation',async()=>{
 const adapter=createSupabaseSendAdapter({schedule:()=>()=>{},timeoutMs:1000});
 try{
  for(const [timestamp,expected] of [['2026-11-09T10:29:25.915533-03:00',Date.parse('2026-11-09T13:29:25.915Z')],['2026-11-09T18:59:25.915533+05:30',Date.parse('2026-11-09T13:29:25.915Z')]] as const){
   const ctx=adapter.openContext({userId:user,companyId:company,conversationId:conversation,sessionKey:'offset-test'},async()=>({data:{...row(),accepted_at:timestamp},error:null}));
   const reply=await ctx.send(request) as {ok:boolean;value:{acceptedAt:number}};assert.equal(reply.ok,true);assert.equal(reply.value.acceptedAt,expected);
  }
  for(const timestamp of ['2026-02-30T10:00:00-03:00','2026-11-09T10:00:00+24:00','2026-11-09T10:00:00+03:60','2026-11-09T10:00:00-03:00\n']){
   const ctx=adapter.openContext({userId:user,companyId:company,conversationId:conversation,sessionKey:'offset-test'},async()=>({data:{...row(),accepted_at:timestamp},error:null}));
   assert.deepEqual(await ctx.send(request),{ok:false,code:'INVALID_RESPONSE'});
  }
 }finally{adapter.signOut();}
});
