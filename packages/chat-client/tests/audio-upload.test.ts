import test from 'node:test';import assert from 'node:assert/strict';
import {createAudioUploadCandidate,AUDIO_UPLOAD_LIMITS,type AudioUploadPort} from '../src/audio-upload.ts';
const payload=()=>Uint8Array.from([1,2,3,4]);
const deferred=<T>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};};
const ready={ok:true,value:{id:'server-attachment',state:'ready'}};
function fixture(upload:AudioUploadPort=async()=>ready,durationMs=1000,read: (max:number,signal:AbortSignal)=>Promise<Uint8Array>=async()=>payload()){
  let current=true,ids=0;const timers=new Set<()=>void>(),calls:{command:unknown;bytes:number[];signal:AbortSignal}[]=[];
  const owner=createAudioUploadCandidate({scope:{companyId:'a',conversationId:'chat-a',current:()=>current},source:{durationMs,read},
    idFactory:()=>{ids++;return'upload-1';},upload:async(command,bytes,signal)=>{calls.push({command,bytes:[...bytes],signal});return upload(command,bytes,signal);},
    timeoutMs:1000,schedule:cb=>{timers.add(cb);return()=>{timers.delete(cb);};}});
  return{owner,calls,ids:()=>ids,lose:()=>{current=false;},timeout:()=>{for(const cb of [...timers])cb();},timers};
}
test('reviewed audio produces only a ready attachment receipt, never a delivery/message or path',async()=>{
  const h=fixture();await h.owner.start();assert.deepEqual(h.owner.snapshot(),{phase:'ready',attachmentId:'server-attachment',notice:null});
  assert.deepEqual(h.calls[0].command,{companyId:'a',conversationId:'chat-a',clientUploadId:'upload-1'});assert.deepEqual(h.calls[0].bytes,[1,2,3,4]);assert.equal(h.ids(),1);assert.equal(h.timers.size,0);
  await h.owner.start();await h.owner.retry();assert.equal(h.calls.length,1);
});
test('empty, oversized, short, invalid and excessive duration fail before upload',async()=>{
  for(const n of [0,499,60501,NaN,Infinity]){const h=fixture(undefined,n);await h.owner.start();assert.equal(h.owner.snapshot().phase,'failed');assert.equal(h.calls.length,0);}
  for(const bytes of [new Uint8Array(),new Uint8Array(AUDIO_UPLOAD_LIMITS.bytes+1)]){const h=fixture(undefined,1000,async()=>bytes);await h.owner.start();assert.equal(h.owner.snapshot().notice,'invalid-audio');assert.equal(h.calls.length,0);}
});
test('duration and byte boundary values are accepted locally, not proof of media validity',async()=>{
  for(const duration of [500,60500]){const h=fixture(undefined,duration,async(max)=>{assert.equal(max,1048576);return new Uint8Array(max);});await h.owner.start();assert.equal(h.owner.snapshot().phase,'ready');}
});
test('scope loss before read or while reading cannot upload or expose an old result',async()=>{
  const before=fixture();before.lose();await before.owner.start();assert.equal(before.calls.length,0);assert.equal(before.owner.snapshot().phase,'closed');
  const d=deferred<Uint8Array>(),entered=deferred<void>();const h=fixture(undefined,1000,async()=>{entered.resolve();return d.promise;});const pending=h.owner.start();await entered.promise;h.lose();d.resolve(payload());await pending;assert.equal(h.calls.length,0);assert.equal(h.owner.snapshot().phase,'closed');
});
test('company/session revocation while submitting hides late receipt and fences retries',async()=>{
  const d=deferred<unknown>(),entered=deferred<void>();const h=fixture(async()=>{entered.resolve();return d.promise;});const pending=h.owner.start();await entered.promise;h.lose();assert.equal(h.owner.snapshot().phase,'closed');d.resolve(ready);await pending;await h.owner.retry();assert.equal(h.calls.length,1);assert.equal(h.owner.snapshot().attachmentId,null);
});
test('explicit cancellation aborts native port and cannot resurrect on late completion',async()=>{
  const d=deferred<unknown>(),entered=deferred<void>();const h=fixture(async()=>{entered.resolve();return d.promise;});const pending=h.owner.start();await entered.promise;h.owner.close();await pending;assert(h.calls[0].signal.aborted);d.resolve(ready);await Promise.resolve();assert.equal(h.owner.snapshot().phase,'closed');assert.equal(h.timers.size,0);
});
test('unknown result retries original snapshot and key, despite source/adapter mutation',async()=>{
  let first=true,reads=0;const bytes=payload();const h=fixture(async(_command,outgoing)=>{if(first){first=false;outgoing.fill(9);throw Error('PRIVATE_TOKEN_PATH');}return ready;},1000,async()=>{reads++;return bytes;});
  await h.owner.start();assert.equal(h.owner.snapshot().phase,'uncertain');bytes.fill(7);await h.owner.retry();assert.equal(h.owner.snapshot().phase,'ready');assert.equal(reads,1);assert.equal(h.ids(),1);assert.deepEqual(h.calls.map(c=>c.bytes),[[1,2,3,4],[1,2,3,4]]);assert.deepEqual(h.calls[0].command,h.calls[1].command);
});
test('quarantine and retry-later never expose attachment ID or claim ready',async()=>{
  let n=0;const h=fixture(async()=>++n===1?{ok:true,value:{id:'not-public-yet',state:'quarantined'}}:n===2?{ok:false,code:'RETRY_LATER'}:ready);
  await h.owner.start();assert.deepEqual(h.owner.snapshot(),{phase:'pending',notice:'awaiting-validation',attachmentId:null});await h.owner.retry();assert.equal(h.owner.snapshot().phase,'pending');await h.owner.retry();assert.equal(h.owner.snapshot().phase,'ready');assert.equal(h.ids(),1);
});
test('explicit terminal rejection cannot be silently resubmitted',async()=>{
  for(const result of [{ok:true,value:{id:'bad-file',state:'rejected'}},...['UNAVAILABLE','CONFLICT','INVALID_INPUT'].map(code=>({ok:false,code}))]){const h=fixture(async()=>result);await h.owner.start();assert.equal(h.owner.snapshot().phase,'rejected');await h.owner.retry();assert.equal(h.calls.length,1);assert.equal(h.owner.snapshot().attachmentId,null);}
});
test('unexpected response fields and exceptions never expose server diagnostics',async()=>{
  for(const result of [{ok:true,value:{id:'server',state:'ready',url:'PRIVATE_URL'}},{...ready,stack:'PRIVATE_STACK'},null,{ok:false,code:'PRIVATE_DETAIL'}]){const h=fixture(async()=>result);await h.owner.start();assert.deepEqual(h.owner.snapshot(),{phase:'uncertain',attachmentId:null,notice:'result-unknown'});}
});
test('timeouts block overlapping retries until non-cooperative I/O actually settles',async()=>{
  const d=deferred<unknown>(),entered=deferred<void>();let n=0;const h=fixture(async()=>{if(++n===1){entered.resolve();return d.promise;}return ready;});
  const pending=h.owner.start();await entered.promise;await h.owner.start();await h.owner.retry();assert.equal(h.calls.length,1);h.timeout();await pending;assert.equal(h.owner.snapshot().phase,'uncertain');assert(h.calls[0].signal.aborted);await h.owner.retry();assert.equal(h.calls.length,1);d.resolve(ready);await new Promise(r=>setImmediate(r));assert.equal(h.owner.snapshot().phase,'uncertain');await h.owner.retry();assert.equal(h.calls.length,2);assert.equal(h.owner.snapshot().phase,'ready');
});
test('read timeout is safe and source errors remain generic',async()=>{
  const d=deferred<Uint8Array>(),entered=deferred<void>();const h=fixture(undefined,1000,async()=>{entered.resolve();return d.promise;});const pending=h.owner.start();await entered.promise;h.timeout();await pending;assert.equal(h.owner.snapshot().phase,'failed');assert.equal(h.calls.length,0);d.resolve(payload());
  const bad=fixture(undefined,1000,async()=>{throw Error('PRIVATE_FILE_URI');});await bad.owner.start();assert.deepEqual(bad.owner.snapshot(),{phase:'failed',notice:'unavailable',attachmentId:null});
});
test('invalid scope identifiers/configuration and injected paths cannot initialize',()=>{
  for(const companyId of ['../a','', 'https://host'])assert.throws(()=>createAudioUploadCandidate({scope:{companyId,conversationId:'chat-a',current:()=>true},source:{durationMs:1000,read:async()=>payload()},upload:async()=>ready,idFactory:()=> 'x',schedule:()=>()=>{},timeoutMs:1000}),/Audio upload unavailable/);
});
test('synchronous timeout and faulty timer cleanup never dispatch an expired upload',async()=>{
  let uploads=0;const owner=createAudioUploadCandidate({scope:{companyId:'a',conversationId:'chat-a',current:()=>true},source:{durationMs:1000,read:async()=>payload()},upload:async()=>{uploads++;return ready;},idFactory:()=> 'intent',timeoutMs:1,schedule:cb=>{cb();return()=>{throw Error('PRIVATE_TIMER');};}});await owner.start();assert.equal(uploads,0);assert.deepEqual(owner.snapshot(),{phase:'failed',notice:'unavailable',attachmentId:null});
});
test('a reentrant observer cancelling before upload cannot dispatch or reject an unhandled retry',async()=>{
  const h=fixture(async()=>({ok:false,code:'RETRY_LATER'}));await h.owner.start();h.owner.subscribe(()=>{if(h.owner.snapshot().phase==='submitting')h.owner.close();});await h.owner.retry();assert.equal(h.calls.length,1);assert.equal(h.owner.snapshot().phase,'closed');
});
