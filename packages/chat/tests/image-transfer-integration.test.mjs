import test from'node:test';import assert from'node:assert/strict';import{createHash}from'node:crypto';import{readFile}from'node:fs/promises';
import{createImageTransferHandler}from'../src/image-transfer-handler.ts';
import{createImagePrivateRead}from'../src/image-private-read.ts';
import{createImageTransfer}from'../../chat-client/src/image-transfer.ts';
import{IMAGE_ORIGIN,IMAGE_PATH,decodeImageDescriptor}from'../../chat-client/src/image-contract.ts';
import{createImageReview}from'../../../apps/mobile/src/image-review.ts';
import{createScopedReviewedImage}from'../../../apps/mobile/src/scoped-reviewed-image.ts';
import{createConversationImageRead}from'../../../apps/mobile/src/conversation-image-read.ts';
const ids=Array.from({length:6},(_,i)=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'));
const[userId,companyId,conversationId,attachmentId,messageId,objectId]=ids,scope={companyId,conversationId},command={...scope,messageId},key='sb_publishable_image_candidate',token='synthetic.session.signature';
const bytes=new Uint8Array(await readFile(new URL('../../../apps/mobile/assets/image-fixtures/guide-clean-jpeg.jpg',import.meta.url))),hash=b=>createHash('sha256').update(b).digest('hex'),sha256=hash(bytes);
const intent={...scope,clientUploadId:'upload-once',sha256,byteLength:bytes.length,mime:'image/jpeg',mode:'original',profile:null},descriptor={...command,attachmentId,sha256,byteLength:bytes.length,mime:'image/jpeg',width:2480,height:3508,mode:'original'},schedule=(fn,ms)=>{const t=setTimeout(fn,ms);return()=>clearTimeout(t);};
function environment(){
 let live=true,removed=false,uploaded=false,inspected=false,accepted=false,uploads=0,reads=0,commits=0,opens=0,objects=0,drop=null,readHook=()=>{},held=null;
 const resolve=async(credential,c)=>{if(!live||removed||credential!==token||JSON.stringify(c)!==JSON.stringify(command)||!accepted)throw Error('private details must never escape');return{...descriptor,objectKey:'q/'+objectId};};
 const privateRead=createImagePrivateRead({resolve,readPrivate:async()=>{reads++;held=Uint8Array.from(bytes);readHook();return held;}});
 const receipt=()=>({...scope,senderId:userId,clientUploadId:intent.clientUploadId,sha256,byteLength:bytes.length,attachmentId,state:inspected?'ready':'quarantined'});
 const backend={userId,upload:async(c,b)=>{uploads++;assert.deepEqual(c,intent);assert.equal(hash(b),sha256);if(!uploaded){uploaded=true;objects++;}return receipt();},status:async()=>{if(!uploaded)throw Error();return receipt();},commit:async(kind,c)=>{assert.equal(c.attachmentId,attachmentId);if(kind==='send'){assert.ok(inspected);commits++;accepted=true;}return{sender_id:userId,company_id:companyId,conversation_id:conversationId,client_message_id:c.clientMessageId,kind:'image',attachment_id:attachmentId,state:accepted?'accepted':'not_observed',...(accepted?{receipt:{id:messageId,sequence:1,accepted_at:'2026-11-17T23:00:00.000Z'}}:{})};},read:privateRead,close(){}};
 const handler=createImageTransferHandler({enabled:true,publishableKey:key,origins:['http://localhost:4173'],open:async(credential,s)=>{opens++;if(!live||credential!==token||s.companyId!==companyId||s.conversationId!==conversationId)throw Error();return backend;}});
 const client=createImageTransfer({enabled:true,origin:IMAGE_ORIGIN,publishableKey:key,userId,current:()=>live,token:()=>token,fetch:async(url,init)=>{const result=await handler(new Request(url,init));if(drop&&String(url).endsWith('/'+drop)){drop=null;throw Error('response lost after server acceptance');}return result;},digest:async b=>hash(b),schedule,timeoutMs:1000});
 return{client,handler,backend,receipt,stats:()=>({uploads,reads,commits,opens,objects}),inspect(){inspected=true;},remove(){removed=true;},revoke(){live=false;},drop(v){drop=v;},readHook(fn){readHook=fn;},held:()=>held};
}
const signal=()=>new AbortController().signal;
test('real image fixture through Request/Response candidate: quarantine, exact commit, private read, removal',async()=>{
 const e=environment(),sent=await e.client.upload(intent,bytes,signal());assert.equal(sent.state,'quarantined');assert.equal(e.stats().commits,0);e.inspect();assert.equal((await e.client.status(intent,signal())).state,'ready');const c={...scope,attachmentId,clientMessageId:'message-once'};
 assert.equal((await e.client.commit('send',c,signal())).state,'accepted');assert.equal((await e.client.commit('lookup',c,signal())).state,'accepted');const r=await e.client.read(command,signal());assert.deepEqual(r.descriptor,descriptor);assert.equal(hash(r.bytes),sha256);assert.ok(e.held().every(x=>x===0));r.bytes.fill(0);e.remove();await assert.rejects(e.client.read(command,signal()));assert.equal(e.stats().reads,1);assert.equal(e.stats().objects,1);e.client.close();
});
test('read authorizes after bytes: removal/revocation, changed manifest and corrupt hash never release data',async()=>{
 for(const kind of ['remove','revoke','manifest','corrupt']){
  let active=true,calls=0,buffer=Uint8Array.from(bytes);
  const read=createImagePrivateRead({resolve:async()=>{calls++;if(!active)throw Error();return{...descriptor,...(kind==='manifest'&&calls>1?{width:1}:{}),objectKey:'q/'+objectId};},readPrivate:async()=>{if(['remove','revoke'].includes(kind))active=false;if(kind==='corrupt')buffer[100]^=1;return buffer;}});
  await assert.rejects(read(token,command,signal()),{message:'Image unavailable'});assert.ok(buffer.every(v=>v===0),kind);
 }
});
test('default OFF, foreign company, oversized/malformed metadata and unknown origin make no storage calls',async()=>{
 const e=environment();await assert.rejects(e.client.upload({...intent,companyId:ids[5]},bytes,signal()));await assert.rejects(e.client.read({...command,conversationId:ids[5]},signal()));assert.equal(e.stats().reads,0);assert.equal(e.stats().uploads,0);
 const req=(origin,meta)=>new Request(IMAGE_ORIGIN+IMAGE_PATH+'upload',{method:'POST',headers:{apikey:key,authorization:'Bearer '+token,origin,'content-type':'application/octet-stream','x-connect-image-intent':JSON.stringify(meta)},body:bytes});
 assert.equal((await e.handler(req('https://evil.test',intent))).status,401);
 assert.equal((await e.handler(req('http://localhost:4173',{...intent,objectKey:'stolen'}))).status,503);
 assert.equal((await e.handler(req('http://localhost:4173',{...intent,byteLength:4194305}))).status,503);
 let opens=0;const off=createImageTransferHandler({publishableKey:key,open:async()=>{opens++;return e.backend;}});assert.equal((await off(req('http://localhost:4173',intent))).status,503);assert.equal(opens,0);e.client.close();
});
test('private manifest cannot smuggle a URL, wrong identity or an extra authority field',()=>{
 for(const changed of [{...descriptor,objectKey:'q/'+objectId},{...descriptor,companyId:ids[5]},{...descriptor,width:16384,height:16384},{...descriptor,mime:'image/svg+xml'}])assert.throws(()=>decodeImageDescriptor(changed,command));
});
function reviewed(e, timer=schedule){
 let current=true;const fns=new Set(),source={uri:'file://owned/image.jpg',name:'Imagem sintética',bytes:bytes.length,mime:'image/jpeg'};
 const review=createImageReview({current:()=>current,subscribe:f=>{fns.add(f);return()=>fns.delete(f);}},{pick:async()=>source,prepare:async s=>({...s,width:2480,height:3508,mode:'original',profile:null}),owns:u=>u===source.uri,read:async()=>Uint8Array.from(bytes),release(){},dispose(){}});
 let ids=0;const create=()=>createScopedReviewedImage({enabled:true,context:{...scope,userId,sessionKey:'synthetic-session'},current:()=>current,review,transport:e.client,digest:async b=>hash(b),createId:()=>++ids===1?'upload-once':'message-once',schedule:timer,timeoutMs:1000});
 return{review,create,close(){current=false;for(const fn of fns)fn();}};
}
test('reviewed image: lost upload acknowledgement reconciles; does not upload twice',async()=>{
 const e=environment(),r=reviewed(e);await r.review.select();const sender=r.create();e.drop('upload');await sender.start();assert.equal(sender.snapshot().phase,'upload-unknown');assert.equal(e.stats().uploads,1);e.inspect();await sender.recover();assert.equal(sender.snapshot().phase,'sent');assert.equal(e.stats().uploads,1);assert.equal(e.stats().commits,1);sender.close();r.close();e.client.close();
});
test('lost commit acknowledgement: exact lookup confirms without a second send',async()=>{
 const e=environment(),r=reviewed(e);e.inspect();await r.review.select();const sender=r.create();e.drop('send');await sender.start();assert.equal(sender.snapshot().phase,'uncertain');await sender.start();await sender.recover();assert.equal(sender.snapshot().phase,'sent');assert.equal(e.stats().commits,1);sender.close();r.close();e.client.close();
});
test('received resource disappears and is released on removal/owner invalidation',async()=>{
 const e=environment();await e.client.upload(intent,bytes,signal());e.inspect();await e.client.commit('send',{...scope,attachmentId,clientMessageId:'message-once'},signal());
 let live=true,releases=0,held=null;const fns=new Set();const scopePort={current:()=>live,subscribe:f=>{fns.add(f);return()=>fns.delete(f);}};
 const reader=createConversationImageRead({command,scope:scopePort,transport:e.client,createResource:async(b,d)=>{held=b;return{preview:{uri:'blob:private-owned',name:'Imagem',mime:d.mime,bytes:d.byteLength,width:d.width,height:d.height,mode:d.mode,profile:null},release(){releases++;}};}});
 await reader.load();assert.equal(reader.snapshot().phase,'ready');assert.ok(held.every(v=>v===0));live=false;for(const f of fns)f();assert.equal(reader.snapshot().preview,null);assert.equal(releases,1);assert.equal(reader.cleanupPending(),false);e.client.close();
});
test('read during I/O rejects changed company and exposes no raw backend error',async()=>{
 const e=environment();const response=await e.handler(new Request(IMAGE_ORIGIN+IMAGE_PATH+'read',{method:'POST',headers:{apikey:key,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({...command,companyId:ids[5]})}));assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});assert.equal(e.stats().reads,0);
});

test('late resource after close is released without presentation; failed cleanup is retained for retry',async()=>{
 let live=true,releaseResource,created=0,removed=0,failRelease=true;const fns=new Set();const pending=new Promise(r=>releaseResource=r);
 const read=createConversationImageRead({command,scope:{current:()=>live,subscribe:f=>{fns.add(f);return()=>fns.delete(f);}},transport:{active:()=>true,read:async()=>({descriptor,bytes:Uint8Array.from(bytes)})},createResource:async()=>{created++;return pending;}});
 const loading=read.load();await new Promise(r=>setImmediate(r));assert.equal(created,1);live=false;for(const f of fns)f();
 releaseResource({preview:{uri:'blob:late',name:'Imagem',mime:descriptor.mime,bytes:descriptor.byteLength,width:descriptor.width,height:descriptor.height,mode:'original',profile:null},release(){if(failRelease)throw Error();removed++;}});
 await loading;assert.equal(read.snapshot().phase,'closed');assert.equal(read.snapshot().preview,null);assert.equal(read.cleanupPending(),true);failRelease=false;assert.equal(read.retryCleanup(),true);assert.equal(removed,1);
});
test('replaced owner while request is pending discards bytes and does not reuse another session',async()=>{
 let live=true,resolveReply;const received=Uint8Array.from(bytes);const fns=new Set();let created=0;
 const read=createConversationImageRead({command,scope:{current:()=>live,subscribe:f=>{fns.add(f);return()=>fns.delete(f);}},transport:{active:()=>true,read:()=>new Promise(r=>resolveReply=r)},createResource:async()=>{created++;throw Error();}});
 const pending=read.load();live=false;for(const f of fns)f();resolveReply({descriptor,bytes:received});await pending;assert.equal(created,0);assert.ok(received.every(v=>v===0));assert.equal(read.snapshot().phase,'closed');
});


// Fake only the sender's clock and inspection time. The JPEG, transfer
// protocol, handler, scoped review and receipt verification run normally.
for (const readyAt of [70_810, 99_000]) test('late inspection at '+readyAt+' ms publishes once without another tap',async()=>{
 const timers=new Map(),e=environment();
 let now=0;
 const r=reviewed(e,(fn,ms)=>{timers.set(fn,now+ms);return()=>timers.delete(fn);});
 await r.review.select();
 const sender=r.create();
 try {
  await sender.start();
  let checks=0;
  while (sender.snapshot().phase==='waiting' && checks++<16) {
   const [fn,time]=[...timers].sort((a,b)=>a[1]-b[1])[0];
   now=time;
   if(now>=readyAt)e.inspect();
   assert.equal(e.stats().commits,0);
   timers.delete(fn);
   fn();
   await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal(sender.snapshot().phase,'sent');
  assert.equal(sender.snapshot().messageId,messageId);
  assert.ok(now>=readyAt && now<=readyAt+10_000);
  assert.equal(timers.size,0);
  await Promise.all([sender.start(),sender.recover()]);
  assert.equal(e.stats().uploads,1);
  assert.equal(e.stats().objects,1);
  assert.equal(e.stats().commits,1);
  for(let i=0;i<2;i++){
   const image=await e.client.read(command,signal());
   assert.equal(hash(image.bytes),sha256);
   image.bytes.fill(0);
  }
 } finally {sender.close();r.close();e.client.close();}
});
