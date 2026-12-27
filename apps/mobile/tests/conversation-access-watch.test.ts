import test from 'node:test';
import assert from 'node:assert/strict';
import {createConversationAccessWatch} from '../src/conversation-access-watch.ts';

const deferred=<T>()=>{let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const flush=async()=>{for(let n=0;n<5;n++)await Promise.resolve();};
function fixture(){
 let timestamp=0,owner=true,closes=0,calls=0,ids=0;
 const timers=new Map<number,{fn:()=>void;delay:number}>(),history:{id:number;fn:()=>void;delay:number}[]=[],signals:AbortSignal[]=[];
 let read:(signal:AbortSignal)=>PromiseLike<boolean>=()=>Promise.resolve(true);
 const options={current:()=>owner,revalidate:(signal:AbortSignal)=>{calls++;signals.push(signal);return read(signal);},close:()=>{closes++;},now:()=>timestamp,
  schedule:(fn:()=>void,delay:number)=>{const id=++ids;timers.set(id,{fn,delay});history.push({id,fn,delay});return()=>{timers.delete(id);};},intervalMs:10,timeoutMs:5};
 let watch:ReturnType<typeof createConversationAccessWatch>|null=null;
 return{options,start:()=>{watch=createConversationAccessWatch(options);return watch;},dispose:()=>watch?.dispose(),time:(n:number)=>{timestamp=n;},owner:(v:boolean)=>{owner=v;},read:(fn:typeof read)=>{read=fn;},calls:()=>calls,closes:()=>closes,signals,timers,history,
  fire(){assert.equal(timers.size,1);const [id,task]=[...timers][0];timers.delete(id);task.fn();}};
}

test('starts with one interval and no I/O; successful reads stay single-flight and schedule only after settlement',async()=>{
 const f=fixture(),held=deferred<boolean>();f.read(()=>held.promise);const watch=f.start();try{
  assert(Object.isFrozen(watch));assert.equal(f.calls(),0);assert.equal(f.timers.size,1);assert.equal(f.history.at(-1)?.delay,10);
  f.time(10);const firstTimer=f.history[0];f.fire();assert.equal(f.calls(),1);assert.equal(f.history.at(-1)?.delay,5);assert.equal(f.timers.size,1);
  firstTimer.fn();assert.equal(f.calls(),1);assert.equal(f.timers.size,1);
  f.time(12);held.resolve(true);await flush();assert.equal(f.closes(),0);assert.equal(f.history.at(-1)?.delay,10);assert.equal(f.timers.size,1);
  f.read(()=>Promise.resolve(true));f.time(22);f.fire();await flush();assert.equal(f.calls(),2);assert.equal(f.closes(),0);assert.equal(f.timers.size,1);
 }finally{watch.dispose();}assert.equal(f.timers.size,0);assert.equal(f.closes(),0);
});

test('early interval and early timeout callbacks rearm the absolute remaining duration without probing early',async()=>{
 const f=fixture(),held=deferred<boolean>();f.read(()=>held.promise);f.start();try{
  f.time(4);f.fire();assert.equal(f.calls(),0);assert.equal(f.history.at(-1)?.delay,6);
  f.time(9);f.fire();assert.equal(f.calls(),0);assert.equal(f.history.at(-1)?.delay,1);
  f.time(10);f.fire();assert.equal(f.calls(),1);
  f.time(12);f.fire();assert.equal(f.calls(),1);assert.equal(f.closes(),0);assert.equal(f.history.at(-1)?.delay,3);
  f.time(15);f.fire();assert.equal(f.closes(),1);assert(f.signals[0].aborted);assert.equal(f.timers.size,0);
  held.resolve(true);await flush();assert.equal(f.calls(),1);assert.equal(f.timers.size,0);
 }finally{f.dispose();}
});

test('negative, rejected, thrown and non-boolean proof results close exactly once and never retry',async()=>{
 for(const read of [()=>Promise.resolve(false),()=>Promise.reject(Error('Private injected diagnostic')),()=>{throw Error('Private injected diagnostic');},()=>Promise.resolve(1 as unknown as boolean)]){
  const f=fixture();f.read(read);f.start();f.time(10);f.fire();await flush();assert.equal(f.calls(),1);assert.equal(f.closes(),1);assert.equal(f.timers.size,0);assert(f.signals[0].aborted);
  for(const task of f.history)task.fn();await flush();f.dispose();assert.equal(f.closes(),1);assert.equal(f.calls(),1);
 }
});

test('stalled probe times out, aborts and cannot reopen on a late success or rejection',async()=>{
 for(const lateSuccess of [true,false]){
  const f=fixture(),held=deferred<boolean>();f.read(()=>held.promise);f.start();f.time(10);f.fire();f.time(15);f.fire();assert.equal(f.closes(),1);assert(f.signals[0].aborted);
  if(lateSuccess)held.resolve(true);else held.reject(Error('Private late rejection'));await flush();assert.equal(f.calls(),1);assert.equal(f.closes(),1);assert.equal(f.timers.size,0);f.dispose();
 }
});

test('absolute timeout rejects a result at or after its deadline even when the timeout callback was delayed',async()=>{
 for(const settledAt of [15,16,60000]){
  const f=fixture(),held=deferred<boolean>();f.read(()=>held.promise);f.start();f.time(10);f.fire();f.time(settledAt);held.resolve(true);await flush();assert.equal(f.closes(),1);assert.equal(f.timers.size,0);assert(f.signals[0].aborted);f.dispose();
 }
});

test('late interval callback keeps its original interval-plus-timeout bound instead of gaining extra time',async()=>{
 const late=fixture(),held=deferred<boolean>();late.read(()=>held.promise);late.start();late.time(12);late.fire();assert.equal(late.calls(),1);assert.equal(late.history.at(-1)?.delay,3);
 late.time(15);held.resolve(true);await flush();assert.equal(late.closes(),1);assert.equal(late.timers.size,0);late.dispose();
 for(const at of [15,100]){const f=fixture();f.start();f.time(at);f.fire();await flush();assert.equal(f.calls(),0);assert.equal(f.closes(),1);assert.equal(f.timers.size,0);f.dispose();}
});

test('dispose cancels a waiting interval silently and rejects already queued callbacks without I/O',async()=>{
 const f=fixture(),watch=f.start(),queued=f.history[0];watch.dispose();watch.dispose();assert.equal(f.timers.size,0);f.time(10);queued.fn();await flush();assert.equal(f.calls(),0);assert.equal(f.closes(),0);
});

test('dispose during a probe aborts silently; late success and rejection cannot affect the closing owner',async()=>{
 for(const lateSuccess of [true,false]){
  const f=fixture(),held=deferred<boolean>();f.read(()=>held.promise);const watch=f.start();f.time(10);f.fire();const queued=f.history.at(-1)!;watch.dispose();assert(f.signals[0].aborted);assert.equal(f.closes(),0);assert.equal(f.timers.size,0);
  if(lateSuccess)held.resolve(true);else held.reject(Error('Private late rejection'));await flush();f.time(15);queued.fn();assert.equal(f.closes(),0);assert.equal(f.calls(),1);assert.equal(f.timers.size,0);
 }
});

test('scope loss before a probe or during its response closes only the captured callback once',async()=>{
 const before=fixture();before.start();before.owner(false);before.time(10);before.fire();assert.equal(before.calls(),0);assert.equal(before.closes(),1);before.dispose();
 const during=fixture(),held=deferred<boolean>();during.read(()=>held.promise);during.start();during.time(10);during.fire();during.owner(false);held.resolve(true);await flush();assert.equal(during.closes(),1);assert.equal(during.timers.size,0);assert(during.signals[0].aborted);during.dispose();
});

test('invalid clock values and a regressing clock close before a probe instead of extending access',async()=>{
 for(const value of [-1,NaN,Infinity,1.5]){
  const f=fixture();f.time(value);f.start();assert.equal(f.closes(),1);assert.equal(f.calls(),0);assert.equal(f.timers.size,0);f.dispose();
 }
 const f=fixture();f.start();f.time(8);f.fire();assert.equal(f.closes(),0);f.time(7);f.fire();assert.equal(f.closes(),1);assert.equal(f.calls(),0);assert.equal(f.timers.size,0);f.dispose();
});

test('clock regression during a held proof invalidates the response',async()=>{
 const f=fixture(),held=deferred<boolean>();f.read(()=>held.promise);f.start();f.time(10);f.fire();f.time(9);held.resolve(true);await flush();assert.equal(f.closes(),1);assert(f.signals[0].aborted);assert.equal(f.timers.size,0);f.dispose();
});

test('throwing clock/current ports and overflowing deadlines fail closed without exposing diagnostics',()=>{
 for(const port of ['now','current'] as const){const f=fixture();f.options[port]=()=>{throw Error('Private injected diagnostic');};assert.doesNotThrow(()=>f.start());assert.equal(f.closes(),1);assert.equal(f.calls(),0);f.dispose();}
 const f=fixture();f.time(Number.MAX_SAFE_INTEGER);f.start();assert.equal(f.closes(),1);assert.equal(f.calls(),0);f.dispose();
});

test('scheduler errors before interval, before probe dispatch and after success stop further work',async()=>{
 for(const failAt of [1,2,3]){
  const f=fixture(),original=f.options.schedule;let calls=0;f.options.schedule=(fn,ms)=>{if(++calls===failAt)throw Error('Private scheduler diagnostic');return original(fn,ms);};f.start();
  if(failAt>1){f.time(10);f.fire();await flush();}assert.equal(f.closes(),1);assert.equal(f.calls(),failAt===3?1:0);assert.equal(f.timers.size,0);f.dispose();
 }
});

test('synchronous anomalous scheduler callbacks never recurse or dispatch a probe',async()=>{
 for(const synchronousAt of [1,2,3]){
  const f=fixture(),original=f.options.schedule;let calls=0,cancelled=0;f.options.schedule=(fn,ms)=>{calls++;if(calls===synchronousAt){fn();return()=>{cancelled++;};}return original(fn,ms);};f.start();
  if(synchronousAt>1){f.time(10);f.fire();await flush();}assert.equal(f.closes(),1);assert.equal(cancelled,1);assert.equal(f.calls(),synchronousAt===3?1:0);assert.equal(f.timers.size,0);f.dispose();
 }
});

test('invalid budgets are rejected before scheduling or I/O',()=>{
 for(const key of ['intervalMs','timeoutMs'] as const)for(const value of [0,-1,1.5,60001,NaN,Infinity]){const f=fixture();assert.throws(()=>createConversationAccessWatch({...f.options,[key]:value}),{message:'Conversation access watch unavailable'});assert.equal(f.history.length,0);assert.equal(f.calls(),0);assert.equal(f.closes(),0);}
 for(const value of [1,60000]){const f=fixture();const watch=createConversationAccessWatch({...f.options,intervalMs:value,timeoutMs:value});assert.equal(f.history[0].delay,value);watch.dispose();assert.equal(f.closes(),0);}
});

test('advisory callback runs only after successful owner and absolute-deadline validation',async()=>{
 for(const at of [14,15,16]){const f=fixture(),held=deferred<boolean>();let applied=0;f.read(()=>held.promise);const watch=createConversationAccessWatch({...f.options,onValidated:()=>{applied++;}});f.time(10);f.fire();f.time(at);held.resolve(true);await flush();assert.equal(applied,at<15?1:0);assert.equal(f.closes(),at<15?0:1);watch.dispose();assert.equal(f.timers.size,0);}
});
test('advisory callback cannot escape disposal or revive a watch when its captured owner closes during publication',async()=>{
 const f=fixture(),held=deferred<boolean>();let applied=0;f.read(()=>held.promise);const watch=createConversationAccessWatch({...f.options,onValidated:()=>{applied++;}});f.time(10);f.fire();watch.dispose();held.resolve(true);await flush();assert.equal(applied,0);assert.equal(f.timers.size,0);
 const g=fixture();const second=createConversationAccessWatch({...g.options,onValidated:()=>{g.owner(false);}});g.time(10);g.fire();await flush();assert.equal(g.closes(),1);assert.equal(g.timers.size,0);second.dispose();
});
