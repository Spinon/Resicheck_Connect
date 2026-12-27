import test from'node:test';import assert from'node:assert/strict';import{createHash}from'node:crypto';
import{createTextSessionChannel}from'../../../packages/chat-client/src/text-session-channel.ts';import{createBasicTextFetch}from'../src/basic-text-http.ts';import{createScopedReviewedAudio}from'../src/scoped-reviewed-audio.ts';
const id=n=>'63000000-0000-4000-8000-'+String(n).padStart(12,'0'),co=id(1),cv=id(2),user=id(3),attachment=id(4),path='q/'+id(5),origin='https://ibdlvlwdzmsrbqadrudb.supabase.co',key='sb_publishable_scoped_audio';const bytes=Uint8Array.from({length:64},(_,i)=>i),digest=async b=>createHash('sha256').update(b).digest('hex');
const tick=()=>new Promise(r=>setImmediate(r));
async function until(p){for(let i=0;i<100&&!p();i++)await tick();assert(p(),'Expected asynchronous state');}
async function fixture({lostUpload=false,lostMessage=false,enabled=true}={}){
 let state='reserved',phase='awaiting_upload',object=false,storedMessage=null,release=null,delay=null,draft={phase:'ready'},reads=0,puts=0,sends=0,lookups=0,statuses=0,ids=0,refresh=0;
 const callbacks=new Set(),draftListeners=new Set(),timers=[],calls=[];
 const schedule=(fn,ms)=>{const t={fn,ms,on:true};timers.push(t);return()=>t.on=false;};
 const row=()=>({id:attachment,companyId:co,conversationId:cv,userId:user,clientUploadId:'intent-1',sha256:createHash('sha256').update(bytes).digest('hex'),byteLength:64,state:state==='reserved'||state==='uploaded'?'quarantined':state});
 const native=async(url,init)=>{
  calls.push({url,init});if(url.endsWith('/auth/v1/user'))return Response.json({id:user,role:'authenticated'});
  if(url.includes('/rest/v1/conversations?'))return Response.json([{id:cv,company_id:co,patient_id:user}]);
  const p=typeof init.body==='string'?JSON.parse(init.body):null;
  if(url.endsWith('/reserve_connect_audio_scoped_v1')){const r=Response.json({created:true,row:row(),upload:{bucket:'connect-private-attachments',objectKey:path,validUntil:new Date(Date.now()+300000).toISOString()}});if(delay==='reserve')return await new Promise(ok=>release=()=>ok(r));return r;}
  if(url.endsWith('/functions/v1/connect-audio-transfer-v1/read')){assert.equal(init.method,'POST');reads++;return new Response(bytes,{headers:{'content-type':'audio/mp4','x-connect-company':co,'x-connect-conversation':cv,'x-connect-attachment':attachment}});}
  if(url.includes('/storage/v1/object/')){assert.equal(url,origin+'/storage/v1/object/'+(init.method==='GET'?'authenticated/':'')+'connect-private-attachments/'+path);if(init.method==='POST'){puts++;assert.deepEqual(new Uint8Array(init.body),bytes);object=true;if(lostUpload){lostUpload=false;throw Error('Lost upload ACK');}return Response.json({Id:id(6),Key:'connect-private-attachments/'+path});}reads++;return new Response(bytes,{headers:{'content-type':'audio/mp4'}});}
  if(url.endsWith('/confirm_connect_audio_scoped_v1')){assert(object);state='uploaded';phase='queued';return Response.json(row());}
  if(url.endsWith('/status_connect_audio_scoped_v1')){statuses++;const response=Response.json({...row(),inspectionPhase:phase});if(delay==='status')return await new Promise(ok=>release=()=>ok(response));return response;}
  if(url.endsWith('/resolve_connect_audio_storage_v1')){assert.equal(state,'ready');return Response.json({attachmentId:attachment,companyId:co,conversationId:cv,objectKey:path,sha256:await digest(bytes),byteLength:64});}
  if(url.endsWith('/send_connect_audio_message_v1')){sends++;assert.equal(p.p_client,'intent-2');storedMessage={sender_id:user,company_id:co,conversation_id:cv,client_message_id:p.p_client,kind:'audio',attachment_id:attachment,state:'accepted',receipt:{id:id(7),sequence:1,accepted_at:'2026-11-11T00:00:00Z'}};if(lostMessage){lostMessage=false;throw Error('Lost message ACK');}return Response.json(storedMessage);}
  if(url.endsWith('/lookup_connect_audio_message_v1')){lookups++;assert.equal(p.p_client,storedMessage.client_message_id);return Response.json(storedMessage);}
  throw Error('Unexpected route '+url);
 };
 const channel=createTextSessionChannel({projectUrl:origin,publishableKey:key,fetch:createBasicTextFetch(native,key,{scopedAudioTransfer:enabled,audioMessages:enabled}),enableScopedAudioTransfer:enabled,enableAudioMessages:enabled,audioDigest:digest,now:Date.now,schedule,timeoutMs:30000});
 const lease=await channel.bindSession({userId:user,sessionKey:'synthetic-session',accessToken:'synthetic.token',expiresAt:Date.now()+3600000});assert(lease.ok);const conversation=lease.value.openConversation(co,cv);
 const controller=createScopedReviewedAudio({enabled,conversation,context:{userId:user,sessionKey:'synthetic-session',companyId:co,conversationId:cv},current:()=>true,draft:{snapshot:()=>draft,subscribe:f=>{draftListeners.add(f);return()=>draftListeners.delete(f);}},source:()=>({durationMs:1000,read:async()=>Uint8Array.from(bytes)}),createId:()=> 'intent-'+(++ids),schedule,timeoutMs:30000,onSent:()=>refresh++});
 return {channel,lease,conversation,controller,calls,timers,get counts(){return{reads,puts,sends,lookups,statuses,refresh};},get draft(){return draft;},setPhase(p){phase=p;if(p==='ready')state='ready';},delay(p){delay=p;},get release(){return release;},changeDraft(){draft={phase:'ready'};for(const f of draftListeners)f();},poll(){const t=timers.find(t=>t.on&&t.ms<30000);assert(t,'Poll scheduled');t.on=false;t.fn();}};
}

test('scoped mobile flow recovers lost upload and message ACKs without another PUT/send; polls inspection and resolves private playback through bound session/native admission',async()=>{
 const f=await fixture({lostUpload:true,lostMessage:true});try{
  const original=f.draft;await f.controller.start();assert.equal(f.controller.snapshot().phase,'upload-unknown');assert.equal(f.counts.puts,1);assert.equal(f.counts.sends,0);assert.equal(f.draft,original);
  await f.controller.recover();assert.equal(f.controller.snapshot().phase,'waiting');assert.equal(f.counts.puts,1);assert.equal(f.counts.sends,0);
  f.setPhase('inspecting');f.poll();await until(()=>f.controller.snapshot().phase==='waiting');assert.equal(f.counts.sends,0);
  f.setPhase('ready');f.poll();await until(()=>f.controller.snapshot().phase==='uncertain');assert.equal(f.counts.sends,1);assert.equal(f.counts.puts,1);assert.equal(f.counts.refresh,0);
  await f.controller.recover();assert.equal(f.controller.snapshot().phase,'sent');assert.equal(f.controller.snapshot().messageId,id(7));assert.equal(f.counts.sends,1);assert.equal(f.counts.lookups,1);assert.equal(f.counts.refresh,1);await f.controller.start();assert.equal(f.counts.sends,1);assert.equal(f.draft,original);
  const data=await f.conversation.audioTransfer.read({companyId:co,conversationId:cv,attachmentId:attachment,byteLength:64,sha256:await digest(bytes)},new AbortController().signal);assert.deepEqual(data,bytes);data.fill(0);assert.equal(f.counts.reads,1);
  const before=f.calls.length;await assert.rejects(f.conversation.audioTransfer.lookup({companyId:id(99),conversationId:cv,clientUploadId:'intent-1'},new AbortController().signal));assert.equal(f.calls.length,before);
 }finally{f.controller.close();f.channel.signOut();}
});

test('OFF does no media IO; timeout never overlaps physical upload work, explicit resume keeps intent; exhausted inspection and draft/context changes never commit unseen results',async()=>{
 const off=await fixture({enabled:false});await off.controller.start();assert.equal(off.conversation.audioTransfer,undefined);assert.equal(off.controller.snapshot().phase,'off');assert.equal(off.counts.puts,0);off.controller.close();off.channel.signOut();
 const f=await fixture();try{
  f.delay('reserve');const pending=f.controller.start();await until(()=>!!f.release);for(const t of [...f.timers].filter(t=>t.on&&t.ms===30000)){t.on=false;t.fn();}await pending;assert.equal(f.controller.snapshot().phase,'upload-unknown');const before=f.calls.length;await f.controller.recover();assert.equal(f.calls.length,before);assert.equal(f.counts.puts,0);
  f.release();await tick();await tick();f.delay(null);await f.controller.recover();assert.equal(f.controller.snapshot().phase,'needs-upload');await f.controller.resumeUpload();assert.equal(f.counts.puts,1);assert.equal(f.controller.snapshot().phase,'waiting');f.setPhase('inspection_failed');await f.controller.recover();assert.equal(f.controller.snapshot().phase,'blocked');assert.equal(f.counts.sends,0);
 }finally{f.controller.close();f.channel.signOut();}
 const late=await fixture();try{late.delay('status');const pending=late.controller.start();await until(()=>!!late.release);late.changeDraft();assert.equal(late.controller.snapshot().phase,'closed');late.release();await pending;await tick();assert.equal(late.counts.sends,0);assert.equal(late.controller.snapshot().messageId,null);}finally{late.controller.close();late.channel.signOut();}
});
