import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {createAudioUploadCandidate} from '../src/audio-upload.ts';
import {createPrivateAttachments} from '../../chat/src/private-attachments.ts';
import {fixture,principal,now} from '../../access/tests/fixtures.ts';
const content=Uint8Array.from([83,89,78,84,72]); // Synthetic bytes, not a playable AAC fixture.
const digest=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function server(){let authority=fixture(),number=0;const objects=new Map<string,Uint8Array>();
  const service=createPrivateAttachments({authority:()=>authority,now:()=>now,maxBytes:1048576,allowedMediaTypes:['audio/mp4'],idFactory:()=> 'server-'+(++number),objects:{
    put:async(key,bytes)=>{assert(!objects.has(key));objects.set(key,Uint8Array.from(bytes));},read:async(key,max)=>{const bytes=objects.get(key);assert(bytes&&bytes.length<=max);return Uint8Array.from(bytes);}},
    // Explicit worker stub: no real codec/malware/container inspection claim.
    inspect:async bytes=>({accepted:true,sha256:digest(bytes),byteLength:bytes.length,mediaType:'audio/mp4'})});
  return{service,objects,revoke:()=>{authority={...authority,memberships:authority.memberships.map(m=>m.userId==='patient-a'?{...m,state:'revoked'}:m)};}};
}
function owner(h:ReturnType<typeof server>,actor:string,companyId='a',conversationId='chat-a',loseAck=false){let first=true;
  return createAudioUploadCandidate({scope:{companyId,conversationId,current:()=>true},source:{durationMs:1000,read:async()=>Uint8Array.from(content)},idFactory:()=> 'audio-operation-1',timeoutMs:1000,
    schedule:(callback,ms)=>{const timer=setTimeout(callback,ms);return()=>clearTimeout(timer);},upload:async(command,bytes)=>{const reply=await h.service.upload(principal(actor),command,bytes);if(loseAck&&first){first=false;throw Error('synthetic response lost');}return reply;}});
}
test('candidate and reused attachment server preserve byte identity across lost ACK retry',async()=>{
  const h=server(),client=owner(h,'patient-a','a','chat-a',true);await client.start();assert.equal(client.snapshot().phase,'uncertain');assert.equal(h.objects.size,1);await client.retry();assert.deepEqual(client.snapshot(),{phase:'ready',notice:null,attachmentId:'server-1'});assert.equal(h.objects.size,1);
  const downloaded=await h.service.download(principal('staff-a'),{companyId:'a',attachmentId:'server-1'});assert(downloaded.ok);assert.deepEqual(downloaded.bytes,content);assert.equal(h.service.audit().length,2);
});
test('server denies forged company/conversation, other patient, manager and ADM despite client current=true',async()=>{
  for(const [actor,company,conversation]of [['patient-other','a','chat-a'],['staff-b','a','chat-a'],['patient-a','b','chat-a'],['patient-a','a','chat-other'],['pending','a','chat-a'],['revoked','a','chat-a'],['manager-a','a','chat-a'],['admin','a','chat-a']]){const h=server(),client=owner(h,actor,company,conversation);await client.start();assert.equal(client.snapshot().phase,'rejected');assert.equal(client.snapshot().attachmentId,null);assert.equal(h.objects.size,0);}
});
test('server revocation before uncertain retry does not reveal a previously accepted attachment',async()=>{
  const h=server(),client=owner(h,'patient-a','a','chat-a',true);await client.start();h.revoke();await client.retry();assert.equal(client.snapshot().phase,'rejected');assert.equal(client.snapshot().attachmentId,null);assert.equal(h.objects.size,1);assert.deepEqual(await h.service.download(principal('patient-a'),{companyId:'a',attachmentId:'server-1'}),{ok:false,code:'UNAVAILABLE'});
});
