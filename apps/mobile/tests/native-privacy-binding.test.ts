import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativePrivacyBinding,type NativePrivacyState} from '../src/native-privacy-binding.ts';
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}
function fixture(){
  let foreground=false,focused=true,epoch=0,covered=false,privateVisible=false,marker:number|null=null;
  const callbacks=new Set<(active:boolean)=>void>(),calls:string[]=[],signals:AbortSignal[]=[];
  const port={
    cover:async():Promise<NativePrivacyState>=>{calls.push('cover');epoch++;covered=true;return{epoch,covered};},
    getState:async():Promise<NativePrivacyState>=>{calls.push('getState');return{epoch,covered};},
    release:async(value:number):Promise<boolean>=>{calls.push('release:'+value);if(!foreground||!focused||epoch!==value||marker!==value)return false;covered=false;return true;},
    invalidate:async(value:number):Promise<boolean>=>{calls.push('invalidate:'+value);if(epoch!==value)return false;epoch++;covered=true;return true;},
  };
  const callbacksPort={suspend:()=>{calls.push('suspend');privateVisible=false;marker=null;},resume:async(value:number,signal:AbortSignal)=>{calls.push('resume:'+value);signals.push(signal);if(signal.aborted)return false;privateVisible=true;marker=value;return true;}};
  const options={native:{cover:()=>port.cover(),getState:()=>port.getState(),release:(e:number)=>port.release(e),invalidate:(e:number)=>port.invalidate(e)},
    foreground:{current:()=>foreground,subscribe:(listener:(active:boolean)=>void)=>{callbacks.add(listener);return()=>{callbacks.delete(listener);};}},
    suspendPrivate:()=>callbacksPort.suspend(),resumePrivate:(e:number,signal:AbortSignal)=>callbacksPort.resume(e,signal)};
  const binding=createNativePrivacyBinding(options);
  return{binding,options,port,callbacksPort,calls,signals,
    activate:()=>{foreground=true;},deactivate:()=>{foreground=false;epoch++;covered=true;},event:(value:boolean)=>{foreground=value;if(!value){epoch++;covered=true;}for(const cb of [...callbacks])cb(value);},
    nativeLoss:()=>{focused=false;epoch++;covered=true;},state:()=>({foreground,epoch,covered,privateVisible,marker,subscribers:callbacks.size})};
}

test('startup suspends immediately; foreground handshake covers before readiness and releases exact rendered epoch',async()=>{
  const f=fixture();assert.deepEqual(f.calls,['suspend']);assert.equal(f.binding.snapshot().stage,'covered');
  f.activate();assert.equal(await f.binding.refresh(),true);
  assert.deepEqual(f.calls,['suspend','suspend','cover','getState','resume:1','getState','release:1']);
  assert.deepEqual(f.binding.snapshot(),{stage:'visible',epoch:1});assert.equal(f.state().privateVisible,true);assert.equal(f.state().covered,false);
  assert(Object.isFrozen(f.binding.snapshot()));f.binding.close();
});

test('loss synchronously suspends private content without waiting for bridge and foreground rebuilds a new epoch',async()=>{
  const f=fixture();f.event(true);await flush();assert.equal(f.binding.snapshot().stage,'visible');
  f.event(false);assert.equal(f.binding.snapshot().stage,'covered');assert.equal(f.state().privateVisible,false);assert.equal(f.state().covered,true);
  const count=f.calls.filter(c=>c.startsWith('release:')).length;f.event(true);await flush();assert.equal(f.binding.snapshot().stage,'visible');
  assert.equal(f.calls.filter(c=>c.startsWith('release:')).length,count+1);assert.equal(f.binding.snapshot().epoch,3);f.binding.close();
});

test('stale asynchronous readiness cannot release or overwrite a newer foreground generation',async()=>{
  const f=fixture(),old=deferred<boolean>();let oldSignal:AbortSignal|null=null,first=true;
  const defaultResume=f.callbacksPort.resume;f.callbacksPort.resume=async(e,s)=>{if(first){first=false;oldSignal=s;return old.promise;}return defaultResume(e,s);};
  f.event(true);await flush();assert.equal(f.binding.snapshot().stage,'preparing');f.event(false);assert.equal((oldSignal as unknown as AbortSignal).aborted,true);
  f.event(true);await flush();assert.equal(f.binding.snapshot().stage,'visible');const current=f.binding.snapshot();old.resolve(true);await flush();
  assert.equal(f.binding.snapshot(),current);assert.deepEqual(f.calls.filter(c=>c.startsWith('release:')),['release:3']);f.binding.close();
});

test('loss during native state lookup prevents private readiness callback entirely',async()=>{
  const f=fixture(),state=deferred<NativePrivacyState>();f.port.getState=()=>state.promise;f.event(true);await flush();f.event(false);
  state.resolve({epoch:1,covered:true});await flush();assert(!f.calls.some(c=>c.startsWith('resume:')||c.startsWith('release:')));assert.equal(f.state().privateVisible,false);f.binding.close();
});

test('native epoch drift or release refusal fails closed, with no optimistic visible state',async()=>{
  for(const mode of ['epoch','refusal'] as const){
    const f=fixture(),resume=f.callbacksPort.resume;f.callbacksPort.resume=async(e,s)=>{const ready=await resume(e,s);if(mode==='epoch')f.nativeLoss();return ready;};
    if(mode==='refusal')f.port.release=async()=>{f.nativeLoss();return false;};
    f.activate();assert.equal(await f.binding.refresh(),false);assert.equal(f.binding.snapshot().stage,'blocked');assert.equal(f.state().privateVisible,false);
    if(mode==='epoch')assert(!f.calls.some(c=>c.startsWith('release:')));f.binding.close();
  }
});

test('cover/state/readiness/release exceptions and readiness=false expose only generic blocked state',async()=>{
  for(const mode of ['cover','state','ready','release','false'] as const){
    const f=fixture();const fail=()=>{throw Error('Synthetic private diagnostic');};
    if(mode==='cover')f.port.cover=async()=>fail();else if(mode==='state')f.port.getState=async()=>fail();else if(mode==='ready')f.callbacksPort.resume=async()=>fail();else if(mode==='release')f.port.release=async()=>fail();else f.callbacksPort.resume=async()=>false;
    f.activate();assert.equal(await f.binding.refresh(),false);assert.deepEqual(f.binding.snapshot(),{stage:'blocked',epoch:null});assert.equal(f.state().privateVisible,false);
    assert(!JSON.stringify(f.binding.snapshot()).includes('diagnostic'));f.binding.close();
  }
});

test('malformed or uncovered native state never authorizes private reconstruction',async()=>{
  for(const state of [{epoch:-1,covered:true},{epoch:NaN,covered:true},{epoch:1.5,covered:true},{epoch:1,covered:'true'},
    {epoch:1,covered:true,private:'unexpected'},{epoch:1,covered:false},null]){
    const f=fixture();f.port.cover=async()=>state as NativePrivacyState;f.activate();assert.equal(await f.binding.refresh(),false);
    assert.equal(f.binding.snapshot().stage,'blocked');assert(!f.calls.some(c=>c.startsWith('resume:')||c.startsWith('release:')));f.binding.close();
  }
});

test('close aborts readiness, unsubscribes and ignores all late work and future refresh',async()=>{
  const f=fixture(),ready=deferred<boolean>();let signal:AbortSignal|null=null;f.callbacksPort.resume=async(_e,s)=>{signal=s;return ready.promise;};
  f.event(true);await flush();f.binding.close();assert.equal((signal as unknown as AbortSignal).aborted,true);assert.equal(f.state().subscribers,0);assert.equal(f.state().privateVisible,false);
  assert.equal(f.binding.snapshot().stage,'closed');ready.resolve(true);await flush();assert(!f.calls.some(c=>c.startsWith('release:')));assert.equal(await f.binding.refresh(),false);
});

test('a new covered epoch is requested on refresh even while already visible',async()=>{
  const f=fixture();f.activate();assert.equal(await f.binding.refresh(),true);assert.equal(f.state().covered,false);
  assert.equal(await f.binding.refresh(),true);assert.equal(f.binding.snapshot().epoch,3);assert.equal(f.calls.filter(c=>c==='cover').length,2);f.binding.close();
});

test('foreground recheck without lifecycle event still suppresses readiness completion',async()=>{
  const f=fixture(),ready=deferred<boolean>();f.callbacksPort.resume=async()=>ready.promise;f.event(true);await flush();
  f.deactivate();ready.resolve(true);await flush();
  assert(!f.calls.some(c=>c.startsWith('release:')));assert.equal(f.state().privateVisible,false);assert.equal(f.binding.snapshot().stage,'covered');f.binding.close();
});

test('fresh foreground signal renews cover even if JS missed a native-only pause notification',async()=>{
  const f=fixture();f.event(true);await flush();assert.equal(f.binding.snapshot().stage,'visible');
  f.deactivate();f.event(true);await flush();assert.equal(f.binding.snapshot().stage,'visible');assert.equal(f.binding.snapshot().epoch,3);f.binding.close();
});

test('native and callback getters are captured once; invalid configuration throws only generic error',async()=>{
  const f=fixture(),reads=new Map<string,number>(),once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);if(reads.get(key)!==1)throw Error('Reread');return value;};f.binding.close();
  const native=Object.fromEntries(Object.entries(f.options.native));for(const [key,value] of Object.entries(f.options.native))Object.defineProperty(native,key,{get:()=>once('native-'+key,value)});
  const foreground=Object.fromEntries(Object.entries(f.options.foreground));for(const [key,value] of Object.entries(f.options.foreground))Object.defineProperty(foreground,key,{get:()=>once('foreground-'+key,value)});
  const api=createNativePrivacyBinding({get native(){return once('native',native) as typeof f.options.native;},get foreground(){return once('foreground',foreground) as typeof f.options.foreground;},
    get suspendPrivate(){return once('suspend',f.options.suspendPrivate) as typeof f.options.suspendPrivate;},get resumePrivate(){return once('resume',f.options.resumePrivate) as typeof f.options.resumePrivate;}});
  f.activate();assert.equal(await api.refresh(),true);assert([...reads.values()].every(count=>count===1));api.close();
  assert.throws(()=>createNativePrivacyBinding({get native():typeof f.options.native{throw Error('Private diagnostic');},foreground:f.options.foreground,suspendPrivate:()=>{},resumePrivate:async()=>true}),{message:'Privacy unavailable'});
});

test('close invalidates its acquired epoch before a pending old release can observe a stale React marker',async()=>{
  const f=fixture(),gate=deferred<boolean>(),called=deferred<number>(),release=f.port.release;
  f.callbacksPort.suspend=()=>{f.calls.push('suspend-delayed-render');}; // React removal has not committed yet.
  f.port.release=async epoch=>{called.resolve(epoch);await gate.promise;return release(epoch);};
  f.activate();const pending=f.binding.refresh(),oldEpoch=await called.promise;const coversBefore=f.calls.filter(c=>c==='cover').length;
  f.binding.close();assert.equal(f.calls.filter(c=>c==='cover').length,coversBefore);assert(f.calls.includes('invalidate:'+oldEpoch));assert(f.state().epoch>oldEpoch);assert.equal(f.state().covered,true);
  gate.resolve(true);assert.equal(await pending,false);assert.equal(f.binding.snapshot().stage,'closed');assert.equal(f.state().covered,true);
  assert.deepEqual(f.calls.filter(c=>c.startsWith('release:')),['release:'+oldEpoch]);
});

test('blocked release and close invalidate only owned epochs without leaking bridge errors',async()=>{
  const f=fixture();f.port.release=async()=>{throw Error('Private native failure');};f.activate();assert.equal(await f.binding.refresh(),false);
  assert.equal(f.calls.filter(c=>c==='cover').length,1);assert(f.calls.includes('invalidate:1'));assert.equal(f.binding.snapshot().stage,'blocked');
  f.port.invalidate=()=>{throw Error('Synchronous private native failure');};assert.doesNotThrow(()=>f.binding.close());assert.equal(f.binding.snapshot().stage,'closed');
  const g=fixture();g.activate();await g.binding.refresh();g.port.invalidate=async()=>{throw Error('Asynchronous private native failure');};assert.doesNotThrow(()=>g.binding.close());await flush();assert.equal(g.binding.snapshot().stage,'closed');
});

test('old close cannot invalidate a newer owner epoch',async()=>{
  const f=fixture();f.activate();await f.binding.refresh();const oldEpoch=f.binding.snapshot().epoch!;
  const newer=await f.options.native.cover();const before=f.state().epoch;f.binding.close();await flush();
  assert(f.calls.includes('invalidate:'+oldEpoch));assert.equal(f.state().epoch,before);assert.equal(f.state().epoch,newer.epoch);assert.equal(f.calls.filter(c=>c==='cover').length,2);
});

test('cover resolving after close cleans its old acquisition by CAS without covering a newer owner',async()=>{
  const f=fixture(),delivery=deferred<NativePrivacyState>(),cover=f.port.cover;let acquired:NativePrivacyState|null=null;
  f.port.cover=async()=>{acquired=await cover();return delivery.promise;};f.activate();const pending=f.binding.refresh();await flush();f.binding.close();
  f.port.cover=cover;const newer=await cover();const before=f.state().epoch;delivery.resolve(acquired!);assert.equal(await pending,false);await flush();
  assert.equal(f.state().epoch,before);assert.equal(f.state().epoch,newer.epoch);assert(f.calls.includes('invalidate:'+acquired!.epoch));assert.equal(f.binding.snapshot().stage,'closed');
});


test('transient native release refusal retries under a new epoch without exposing stale content',async()=>{
 const f=fixture(),release=f.port.release;let count=0;
 f.port.release=async e=>++count===1?false:release(e);
 try{f.event(true);await flush();assert.equal(f.binding.snapshot().stage,'blocked');assert.equal(f.state().privateVisible,false);
 await new Promise(r=>setTimeout(r,360));assert.equal(count,2);assert.equal(f.binding.snapshot().stage,'visible');assert.equal(f.state().marker,f.state().epoch);
 }finally{f.binding.close();}
});
test('retry budget is bounded and a background event cancels pending native recovery',async()=>{
 for(const background of [false,true]){const f=fixture();let attempts=0;f.port.release=async()=>{attempts++;return false;};
 try{f.event(true);await flush();if(background)f.event(false);await new Promise(r=>setTimeout(r,1050));
 assert.equal(attempts,background?1:3);assert.equal(f.state().privateVisible,false);assert.equal(f.state().covered,true);
 }finally{f.binding.close();}}
});
