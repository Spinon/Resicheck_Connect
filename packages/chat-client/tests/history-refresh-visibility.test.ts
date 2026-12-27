import test from 'node:test';
import assert from 'node:assert/strict';
import {createHistoryWindow} from '../src/history-window.ts';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const row=(sequence:number)=>({id:id(sequence+10),company_id:id(2),conversation_id:id(3),sender_id:id(1),sender_role:'patient',sequence,accepted_at:'2026-11-08T10:00:00Z',kind:'text',body:'Mensagem fictícia',important:false});
const page=(start=25)=>({items:Array.from({length:25},(_,i)=>row(start-i)),hasOlder:true});
const flush=()=>new Promise<void>(r=>setImmediate(r));
function setup(){
 let live=true,reads=0,resolve!:(v:unknown)=>void,reject!:(e:unknown)=>void;
 const timers=new Set<()=>void>();
 let read=async():Promise<unknown>=>page();
 const h=createHistoryWindow({context:{userId:id(1),sessionKey:'synthetic',companyId:id(2),conversationId:id(3)},current:()=>live,readPort:()=>{reads++;return read();},timeoutMs:1000,schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};}});
 return {h,reads:()=>reads,lose:()=>{live=false;},hold:()=>{read=()=>new Promise((a,b)=>{resolve=a;reject=b;});},resolve:(v:unknown)=>resolve(v),reject:()=>reject(Error('Private diagnostic')),timeout:()=>{for(const f of [...timers])f();},reply:(value:unknown)=>{read=async()=>value;}};
}
test('latest refresh keeps immutable validated rows visible until atomic replacement',async()=>{
 const f=setup();await f.h.loadLatest();const before=f.h.snapshot();f.hold();const p=f.h.refreshLatest();await flush();
 const loading=f.h.snapshot();assert.equal(loading.status,'loading');assert.equal(loading.busy,true);assert.equal(loading.messages,before.messages);assert.equal(loading.hasOlder,true);
 assert.equal(await f.h.refreshLatest(),false);assert.equal(f.reads(),2);
 f.resolve(page(26));assert(await p);assert.deepEqual(f.h.snapshot().messages.map(x=>x.sequence),Array.from({length:25},(_,i)=>i+2));assert.equal(before.messages[0].sequence,1);f.h.close();
});
test('refresh from an older window preserves cursor metadata only while pending',async()=>{
 const f=setup();f.reply(page(75));await f.h.loadLatest();f.reply(page(50));await f.h.loadOlder();const before=f.h.snapshot();assert.equal(before.messages.length,50);assert(before.olderWindow);
 f.hold();const p=f.h.refreshLatest();await flush();assert.equal(f.h.snapshot().messages,before.messages);assert.equal(f.h.snapshot().olderWindow,true);
 f.resolve(page(80));assert(await p);assert.equal(f.h.snapshot().messages.length,25);assert.equal(f.h.snapshot().olderWindow,false);assert.equal(f.h.snapshot().prunedNewer,0);f.h.close();
});
test('generic failure clears retained rows and never exposes error diagnostics',async()=>{
 const f=setup();await f.h.loadLatest();f.hold();const p=f.h.refreshLatest();await flush();f.reject();assert.equal(await p,false);assert.equal(f.h.snapshot().status,'failed');assert.equal(f.h.snapshot().messages.length,0);assert(!JSON.stringify(f.h.snapshot()).includes('Private'));f.h.close();
});
test('invalid or foreign latest reply clears previous valid rows rather than retaining them',async()=>{
 for(const reply of [{...page(),debug:'private'},{items:[{...row(26),company_id:id(8)}],hasOlder:false}]){
  const f=setup();await f.h.loadLatest();f.hold();const p=f.h.refreshLatest();await flush();f.resolve(reply);assert.equal(await p,false);assert.equal(f.h.snapshot().messages.length,0);f.h.close();
 }
});
test('timeout clears visible rows but keeps noncooperative I/O admission occupied',async()=>{
 const f=setup();await f.h.loadLatest();f.hold();const p=f.h.refreshLatest();await flush();f.timeout();assert.equal(await p,false);assert.equal(f.h.snapshot().messages.length,0);assert.equal(f.h.snapshot().busy,true);assert.equal(await f.h.refreshLatest(),false);assert.equal(f.reads(),2);
 f.resolve(page(26));await flush();assert.equal(f.h.snapshot().messages.length,0);assert.equal(f.h.snapshot().busy,false);f.h.close();
});
test('context loss and close clear immediately despite a retained window and late result',async()=>{
 for(const action of ['lose','close'] as const){const f=setup();await f.h.loadLatest();f.hold();const p=f.h.refreshLatest();await flush();if(action==='lose')f.lose();else f.h.close();assert.equal(f.h.snapshot().messages.length,0);assert.equal(await p,false);f.resolve(page(26));await flush();assert.equal(f.h.snapshot().messages.length,0);assert.equal(await f.h.refreshLatest(),false);f.h.close();}
});
test('an authorized empty latest reply replaces old rows without implying deletion elsewhere',async()=>{
 const f=setup();await f.h.loadLatest();f.hold();const p=f.h.refreshLatest();await flush();f.resolve({items:[],hasOlder:false});assert(await p);assert.equal(f.h.snapshot().status,'ready');assert.equal(f.h.snapshot().messages.length,0);assert.equal(f.h.snapshot().hasOlder,false);f.h.close();
});
