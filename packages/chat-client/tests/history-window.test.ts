import test from 'node:test';
import assert from 'node:assert/strict';
import {createHistoryWindow,type HistoryWindowRequest} from '../src/history-window.ts';
const user='10000000-0000-4000-8000-000000000001',company='20000000-0000-4000-8000-000000000001',conversation='30000000-0000-4000-8000-000000000001',other='50000000-0000-4000-8000-000000000001';
const id=(n:number)=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(sequence:number)=>({id:id(sequence),company_id:company,conversation_id:conversation,sender_id:user,sender_role:'patient',sequence,accepted_at:'2026-11-12T12:00:00.123999+00:00',kind:'text',body:'Mensagem fictícia '+sequence+' 👩🏾‍⚕️',important:false});
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}
function setup(options:{maxMessages?:number;maxPageBytes?:number}={}){
  let live=true;const data=Array.from({length:237},(_,i)=>row(i+1)),calls:{request:HistoryWindowRequest;signal:AbortSignal}[]=[],timers=new Set<()=>void>();
  const port={read:async(request:HistoryWindowRequest):Promise<unknown>=>{const available=data.filter(r=>request.before===null||r.sequence<request.before).sort((a,b)=>b.sequence-a.sequence);return{items:available.slice(0,request.limit),hasOlder:available.length>request.limit};}};
  const context={userId:user,sessionKey:'synthetic-history-session',companyId:company,conversationId:conversation};
  const window=createHistoryWindow({context,readPort:async(request,signal)=>{calls.push({request,signal});return port.read(request);},current:()=>live,schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:1000,...options});
  return{window,data,calls,port,context,lose:()=>{live=false;},timeout:()=>{for(const fn of [...timers])fn();}};
}

test('initial page is only latest25 descending from port, rendered ascending without draining older pages',async()=>{
  const f=setup();assert(await f.window.loadLatest());assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].request,{companyId:company,conversationId:conversation,before:null,limit:25});assert(Object.isFrozen(f.calls[0].request));
  const s=f.window.snapshot();assert.equal(s.messages.length,25);assert.equal(s.messages[0].sequence,213);assert.equal(s.messages.at(-1)!.sequence,237);assert.equal(s.hasOlder,true);assert.equal(s.olderWindow,false);assert(Object.isFrozen(s.messages));assert(Object.isFrozen(s.messages[0]));assert.equal(s.messages[0].acceptedAt,Date.parse('2026-11-12T12:00:00.123Z'));f.window.close();
});

test('older pages use exclusive cursor and cap100 by trimming newer rows, while refresh returns latest including a new send',async()=>{
  const f=setup();await f.window.loadLatest();for(let i=0;i<4;i++)assert(await f.window.loadOlder());
  assert.deepEqual(f.calls.map(c=>c.request.before),[null,213,188,163,138]);const s=f.window.snapshot();assert.equal(s.messages.length,100);assert.equal(s.messages[0].sequence,113);assert.equal(s.messages.at(-1)!.sequence,212);assert.equal(s.prunedNewer,25);assert.equal(s.olderWindow,true);
  f.data.push(row(238));assert(await f.window.refreshLatest());assert.equal(f.window.snapshot().messages[0].sequence,214);assert.equal(f.window.snapshot().messages.at(-1)!.sequence,238);assert.equal(f.window.snapshot().messages.length,25);assert.equal(f.window.snapshot().prunedNewer,0);assert.equal(f.window.snapshot().olderWindow,false);assert.equal(new Set(f.window.snapshot().messages.map(m=>m.id)).size,25);f.window.close();
});

test('noncontiguous sequences are valid and never filled or interpreted as deletion',async()=>{
  const f=setup();f.port.read=async()=>({items:[row(200),row(70),row(2)],hasOlder:false});assert(await f.window.loadLatest());assert.deepEqual(f.window.snapshot().messages.map(m=>m.sequence),[2,70,200]);assert.equal(await f.window.loadOlder(),false);assert.equal(f.calls.length,1);f.window.close();
});

test('foreign scope, extra fields, malformed ordering/duplicates and more than25 rows are rejected and cleared',async()=>{
  for(const reply of [{items:[{...row(2),company_id:other}],hasOlder:false},{items:[{...row(2),conversation_id:other}],hasOlder:false},
    {items:[row(1),row(2)],hasOlder:false},{items:[row(2),row(2)],hasOlder:false},{items:[row(2),{...row(1),id:id(2)}],hasOlder:false},
    {items:Array.from({length:26},(_,i)=>row(100-i)),hasOlder:false},{items:[row(2)],hasOlder:true},{items:[],hasOlder:true},
    {items:[row(2)],hasOlder:false,debug:'private'},{items:[{...row(2),private:'unexpected'}],hasOlder:false}]){
    const f=setup();f.port.read=async()=>reply;assert.equal(await f.window.loadLatest(),false);assert.equal(f.window.snapshot().status,'failed');assert.equal(f.window.snapshot().messages.length,0);f.window.close();
  }
});

test('text/time/sequence/author validation and UTF8 serialized-page budget are strict',async()=>{
  for(const changed of [{sender_role:'manager'},{kind:'audio'},{sequence:'2'},{sequence:0},{sequence:Number.MAX_SAFE_INTEGER+1},
    {accepted_at:'2026-02-30T12:00:00Z'},{body:'\ud800'},{body:'x'.repeat(2001)},{important:'true'}]){
    const f=setup();f.port.read=async()=>({items:[{...row(2),...changed}],hasOlder:false});assert.equal(await f.window.loadLatest(),false);f.window.close();
  }
  const f=setup({maxPageBytes:512});f.port.read=async()=>({items:[{...row(2),body:'á'.repeat(200)}],hasOlder:false});assert.equal(await f.window.loadLatest(),false);assert.equal(f.window.snapshot().messages.length,0);f.window.close();
});

test('older cursor equality and repeated ID from the retained window cannot leak or overlap rows',async()=>{
  for(const kind of ['equal','id'] as const){const f=setup();await f.window.loadLatest();f.port.read=async()=>({items:[kind==='equal'?row(213):{...row(212),id:id(237)}],hasOlder:false});assert.equal(await f.window.loadOlder(),false);assert.equal(f.window.snapshot().messages.length,0);f.window.close();}
});

test('request/context and row getter snapshots cannot mutate routing or content after validation',async()=>{
  const f=setup(),original=f.port.read;f.context.companyId=other;f.context.conversationId=other;let reads=0;f.port.read=async request=>{assert.equal(request.companyId,company);const page=await original(request) as {items:unknown[];hasOlder:boolean};const top=row(237);page.items[0]={...top,get body(){reads++;return reads===1?top.body:'private mutated';}};return page;};
  assert(await f.window.loadLatest());assert.equal(reads,1);assert.equal(f.window.snapshot().messages.at(-1)!.text,row(237).body);f.window.close();
});

test('context loss/logout clears immediately and a late page cannot resurrect private rows or become live again',async()=>{
  const f=setup(),gate=deferred<unknown>();f.port.read=()=>gate.promise;const pending=f.window.loadLatest();await flush();f.lose();assert.equal(f.window.snapshot().status,'unavailable');assert.equal(f.window.snapshot().messages.length,0);gate.resolve({items:[row(1)],hasOlder:false});assert.equal(await pending,false);assert.equal(await f.window.refreshLatest(),false);assert.equal(f.calls.length,1);f.window.close();
});

test('closed old handle cannot affect a newer context and stale completion is discarded',async()=>{
  const old=setup(),gate=deferred<unknown>();old.port.read=()=>gate.promise;const pending=old.window.loadLatest();await flush();old.window.close();assert.equal(await pending,false);
  const next=setup();assert(await next.window.loadLatest());const before=next.window.snapshot();gate.resolve({items:[row(1)],hasOlder:false});await flush();assert.equal(next.window.snapshot(),before);assert.equal(old.window.snapshot().messages.length,0);assert.equal(await old.window.loadOlder(),false);next.window.close();
});

test('timeout settles presentation but does not admit overlapping abandoned I/O or auto-retry',async()=>{
  const f=setup(),gate=deferred<unknown>();f.port.read=()=>gate.promise;const pending=f.window.loadLatest();await flush();assert.equal(await f.window.loadOlder(),false);f.timeout();assert.equal(await pending,false);assert.equal(f.calls[0].signal.aborted,true);assert.equal(f.window.snapshot().busy,true);assert.equal(await f.window.refreshLatest(),false);assert.equal(f.calls.length,1);
  gate.resolve({items:[row(1)],hasOlder:false});await flush();assert.equal(f.window.snapshot().messages.length,0);assert.equal(f.window.snapshot().busy,false);f.port.read=async()=>({items:[row(2)],hasOlder:false});assert(await f.window.refreshLatest());f.window.close();
});

test('empty authorized conversation ends older pagination and errors never expose diagnostics',async()=>{
  const f=setup();f.port.read=async()=>({items:[],hasOlder:false});assert(await f.window.loadLatest());assert.equal(f.window.snapshot().hasOlder,false);assert.equal(await f.window.loadOlder(),false);
  f.port.read=async()=>{throw Error('Private database diagnostic');};assert.equal(await f.window.refreshLatest(),false);assert.equal(f.window.snapshot().messages.length,0);assert(!JSON.stringify(f.window.snapshot()).includes('diagnostic'));f.window.close();
});

test('periodic latest without segmented cache is silent on equivalent rows but retains physical admission',async()=>{
 const f=setup();await f.window.loadLatest();const snapshot=f.window.snapshot();let notices=0;f.window.subscribe(()=>notices++);const wait=deferred<unknown>();f.port.read=()=>wait.promise;
 const reading=f.window.pollLatest();await flush();assert.equal(f.window.snapshot(),snapshot);assert.equal(await f.window.pollLatest(),false);assert.equal(await f.window.refreshLatest(),false);
 wait.resolve({items:f.data.slice(-25).reverse(),hasOlder:true});assert(await reading);assert.equal(f.window.snapshot(),snapshot);assert.equal(notices,0);
 f.port.read=async()=>({items:[{...row(238),body:'Synthetic actual arrival'},...f.data.slice(-24).reverse()],hasOlder:true});assert(await f.window.pollLatest());assert.equal(notices,1);assert.equal(f.window.snapshot().messages.at(-1)?.sequence,238);
 f.port.read=async()=>{throw Error('Private read failure');};assert.equal(await f.window.pollLatest(),false);assert.equal(f.window.snapshot().messages.length,0);assert.equal(f.window.snapshot().status,'failed');f.window.close();
});
