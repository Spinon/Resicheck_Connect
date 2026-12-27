import test from'node:test';import assert from'node:assert/strict';import{createConversationAudioPlayback}from'../src/conversation-audio-playback.ts';
const id=n=>'58000000-0000-4000-8000-'+String(n).padStart(12,'0'),co=id(1),cv=id(2),messageId=id(3),tick=()=>new Promise(r=>setImmediate(r));
test('playback OFF does no IO; explicit authorized play clears buffers, finish and context loss; wrong descriptor cannot read',async()=>{let valid=true,resolves=0,reads=0,plays=0,clears=0,finish,held,foreign=false,hold=false,release;const listeners=new Set(),conversation={active:()=>valid,onClose:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},audioTransfer:{read:async()=>{reads++;held=new Uint8Array([1,2,3]);if(hold)await new Promise(r=>release=r);return held;}}},deps={conversation,companyId:co,conversationId:cv,messageId,current:()=>valid,resolve:async()=>{resolves++;return{messageId,companyId:foreign?id(99):co,conversationId:cv,attachmentId:id(4),byteLength:3,sha256:'a'.repeat(64)};},player:{loadAndPlay:async(bytes,current,done)=>{assert(current());assert.deepEqual(bytes,new Uint8Array([1,2,3]));plays++;finish=done;},clear:async()=>{clears++;}}};const off=createConversationAudioPlayback(deps);await off.play();assert.equal(resolves,0);assert.equal(listeners.size,0);off.close();const f=createConversationAudioPlayback({...deps,enabled:true});await f.play();assert.equal(f.snapshot().phase,'playing');assert(held.every(x=>x===0));finish();await tick();assert.equal(f.snapshot().phase,'ready');foreign=true;await f.play();assert.equal(f.snapshot().phase,'failed');assert.equal(reads,1);foreign=false;hold=true;const pending=f.play();await tick();valid=false;for(const fn of [...listeners])fn();release();await pending;assert.equal(f.snapshot().phase,'closed');assert.equal(plays,1);assert(held.every(x=>x===0));assert(clears>=2);assert.equal(listeners.size,0);});

test('closing removed audio still stops playback when detaching its observer throws',async()=>{
 let valid=true,reads=0,plays=0,clears=0,playing=false,detaches=0;
 const f=createConversationAudioPlayback({enabled:true,companyId:co,conversationId:cv,messageId,current:()=>valid,
 conversation:{active:()=>true,onClose:()=>()=>{detaches++;throw Error('Synthetic detach failure');},audioTransfer:{read:async()=>{reads++;return new Uint8Array([1,2,3]);}}},
 resolve:async()=>({messageId,companyId:co,conversationId:cv,attachmentId:id(4),byteLength:3,sha256:'a'.repeat(64)}),
 player:{loadAndPlay:async()=>{plays++;playing=true;},clear:async()=>{clears++;playing=false;}}
 });
 await f.play();assert.equal(f.snapshot().phase,'playing');assert(playing);
 valid=false;
 assert.doesNotThrow(()=>f.snapshot());
 await tick();assert.equal(f.snapshot().phase,'closed');assert.equal(playing,false);assert.equal(clears,1);
 await f.play();f.close();assert.equal(reads,1);assert.equal(plays,1);assert.equal(detaches,1);
});

test('synchronous context closure cannot fail construction or start audio when detach throws',async()=>{
 let reads=0,plays=0,clears=0,detaches=0,f;
 assert.doesNotThrow(()=>{f=createConversationAudioPlayback({enabled:true,companyId:co,conversationId:cv,messageId,current:()=>true,
 conversation:{active:()=>true,onClose:fn=>{fn();return()=>{detaches++;throw Error('Synthetic detach failure');};},audioTransfer:{read:async()=>{reads++;return new Uint8Array([1]);}}},
 resolve:async()=>{throw Error('Must not resolve');},
 player:{loadAndPlay:async()=>{plays++;},clear:async()=>{clears++;}}
 });});
 await tick();assert.equal(f.snapshot().phase,'closed');await f.play();assert.equal(reads,0);assert.equal(plays,0);assert.equal(clears,1);assert.equal(detaches,1);
});
