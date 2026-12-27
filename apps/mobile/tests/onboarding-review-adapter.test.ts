import test from 'node:test';import assert from 'node:assert/strict';
import {createOnboardingReviewAdapter,type ReviewLease,type ProfileReviewIntent,type CompanyReviewIntent} from '../src/onboarding-review-adapter.ts';
import type {SignupReviewCommand} from '../../../packages/chat-client/src/signup-review-rpc.ts';
const user='10000000-0000-4000-8000-000000000001',request='20000000-0000-4000-8000-000000000001',operation='30000000-0000-4000-8000-000000000001',evidence='40000000-0000-4000-8000-000000000001',second='40000000-0000-4000-8000-000000000002',company='50000000-0000-4000-8000-000000000001';
const intent:ProfileReviewIntent={requestId:request,operationId:operation,evidenceId:evidence},companyIntent:CompanyReviewIntent={requestId:request,operationId:operation,registryEvidenceId:evidence,representationEvidenceId:second};
const cpf='00000001082',masked='000.000.010-82';
const ack=()=>({request_id:request,state:'approved',identity_state:'confirmed',account_state:'active'});
const companyAck=()=>({request_id:request,operation_id:operation,company_id:company,decision:'approved',decision_recorded_at:'2026-11-09T18:00:00+00:00',historical:true,replayed:true});
const deferred=<T>()=>{let resolve!:(x:T)=>void;return {promise:new Promise<T>(r=>{resolve=r;}),resolve:(x:T)=>resolve(x)};};
const tick=async()=>{await Promise.resolve();await Promise.resolve();};
function fixture(){
 let current=true,failReads=false,companies=false,requestId=request;let blockedReads:Promise<void>|null=null;const timers=new Set<()=>void>(),calls:SignupReviewCommand[]=[],reads:string[]=[];
 let handler:ReviewLease['signupReview']=async c=>({data:c.name==='my_profile_review'||c.name==='my_company_review'?{request_id:request,state:'waiting'}:c.name==='finalize_company_registration'?companyAck():ack(),error:null});
 const lease:ReviewLease={userId:user,sessionKey:'synthetic-review-scope',close:()=>{},signupReview:(c,s)=>{calls.push(c);return handler(c,s);},onboarding:async(c)=>{
  reads.push(c.name);if(blockedReads)await blockedReads;if(failReads)throw Error('private read diagnostic');
  if(c.name==='my_profile_registration')return {data:{profile_id:user,display_name:'Synthetic',registration_state:'approved',identity_state:'confirmed'},error:null};
  if(c.name==='my_profile_registration_request')return {data:{request_id:requestId,registration_state:'approved'},error:null};
  if(c.name==='my_company_registration_page')return {data:{request_ids:companies?[request]:[],has_more:false,next_cursor:null},error:null};
  if(c.name==='my_company_registration')return {data:{request_id:request,company_id:company,name:'Synthetic Company',address:'',phone:'',registration_state:'approved',representation_state:'disputed'},error:null};
  throw Error('Unexpected synthetic endpoint');
 }};
 const deps={lease,createId:()=>operation,current:()=>current,schedule:(fn:()=>void)=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:1000};
 const adapter=createOnboardingReviewAdapter(deps);
 return {adapter,deps,lease,calls,reads,timers,setCurrent:(v:boolean)=>{current=v;},setHandler:(v:typeof handler)=>{handler=v;},failReads:()=>{failReads=true;},hasCompany:()=>{companies=true;},changeRequest:(id:string)=>{requestId=id;},blockReads:(wait:Promise<void>)=>{blockedReads=wait;},fire:()=>{for(const fn of [...timers])fn();}};
}
test('applicant reads are minimal and never turn a ready or complete review into authorization',async()=>{
 const f=fixture();assert.deepEqual(await f.adapter.profileReview(request),{ok:true,value:{requestId:request,state:'waiting'}});
 f.setHandler(async()=>({data:{request_id:request,state:'ready',registry_evidence_id:evidence,representation_evidence_id:second,expires_at:'2026-11-09T18:00:00Z'},error:null}));
 const result=await f.adapter.companyReview(request);assert(result.ok);assert.equal(result.value.state,'ready');assert(!Object.hasOwn(result.value,'active'));assert(Object.isFrozen(result.value));f.adapter.close();assert.equal(f.timers.size,0);
});
test('profile finalization accepts canonical and masked CPF, emits digits only and reconciles using reads',async()=>{
 for(const input of [cpf,masked]){const f=fixture(),r=await f.adapter.finalizeProfile(intent,input);assert(r.ok);assert.equal(r.write,'acknowledged');assert.equal(r.accessReloadRequired,true);assert.equal(r.recovery?.profileRequestId,request);assert.equal(r.recovery?.profile.chatAllowed,false);assert.deepEqual(f.calls,[{name:'finalize_profile_registration',params:{p_request:request,p_cpf:cpf,p_evidence:evidence,p_operation:operation}}]);assert.deepEqual(f.reads.sort(),['my_company_registration_page','my_profile_registration','my_profile_registration_request']);assert(!JSON.stringify(r).includes(cpf));f.adapter.close();}
});
test('invalid IDs, check digits and same company proof refuse before any write or read',async()=>{
 const f=fixture();for(const value of ['', '11111111111','000.000.010-81','00000001082 ','٠٠٠٠٠٠٠١٠٨٢'])assert.deepEqual(await f.adapter.finalizeProfile(intent,value),{ok:false,code:'INVALID_INPUT'});
 assert.deepEqual(await f.adapter.finalizeProfile({...intent,operationId:'invalid'},cpf),{ok:false,code:'INVALID_INPUT'});
 assert.deepEqual(await f.adapter.finalizeCompany({...companyIntent,representationEvidenceId:evidence}),{ok:false,code:'INVALID_INPUT'});
 assert.deepEqual(await f.adapter.finalizeProfile(null as unknown as ProfileReviewIntent,cpf),{ok:false,code:'INVALID_INPUT'});assert.equal(f.calls.length,0);assert.equal(f.reads.length,0);f.adapter.close();
});
test('company historical receipt stays separate from current disputed registration and grants no chat',async()=>{
 const f=fixture();f.hasCompany();const r=await f.adapter.finalizeCompany(companyIntent);assert(r.ok);assert.equal(r.companyReceipt?.historical,true);assert.equal(r.companyReceipt?.replayed,true);assert.equal(r.recovery?.companies[0]?.representation,'disputed');assert.equal(r.recovery?.companies[0]?.chatAllowed,false);assert.equal(r.accessReloadRequired,true);assert.equal(f.calls.length,1);f.adapter.close();
});
test('lost write response performs only read reconciliation and reports UNCERTAIN even if approved is observed',async()=>{
 const f=fixture();f.setHandler(async()=>{throw Error('private secret diagnostic');});const r=await f.adapter.finalizeProfile(intent,cpf);assert(!r.ok&&r.code==='UNCERTAIN');assert.equal(r.recovery?.profile.kind,'profile');assert.equal(r.operationId,operation);assert.equal(r.accessReloadRequired,true);assert.equal(f.calls.length,1);assert.equal(f.reads.length,3);assert(!JSON.stringify(r).includes('private'));f.adapter.close();
});
test('malformed success and unclassified server responses cannot fabricate an acknowledgement',async()=>{
 for(const reply of [{data:{...ack(),request_id:second},error:null},{data:{...ack(),private_notes:'private'},error:null},{data:null,error:{code:'UNCLASSIFIED'}}]){const f=fixture();f.setHandler(async()=>reply);const r=await f.adapter.finalizeProfile(intent,cpf);assert(!r.ok&&r.code==='UNCERTAIN');assert.equal(f.calls.length,1);assert.equal(f.reads.length,3);f.adapter.close();}
});
test('acknowledgement does not invent registration state when recovery is unavailable or changed',async()=>{
 const f=fixture();f.failReads();const r=await f.adapter.finalizeProfile(intent,cpf);assert(r.ok);assert.equal(r.recovery,null);assert.equal(r.accessReloadRequired,true);assert.equal(f.calls.length,1);f.adapter.close();
 const g=fixture();g.changeRequest(second);const changed=await g.adapter.finalizeProfile(intent,cpf);assert(changed.ok);assert.equal(changed.requestId,request);assert.equal(changed.recovery?.profileRequestId,second);assert.equal(changed.accessReloadRequired,true);g.adapter.close();
});
test('definite refusals strip diagnostics and do not silently retry or claim business state',async()=>{
 for(const code of ['P0001','42501','40001','40P01','RATE_LIMITED']){const f=fixture();f.setHandler(async()=>({data:null,error:{code,message:'private note'}}));assert.deepEqual(await f.adapter.finalizeProfile(intent,cpf),{ok:false,code:'UNAVAILABLE'});assert.equal(f.calls.length,1);assert.equal(f.reads.length,0);f.adapter.close();}
});
test('double tap cannot dispatch a second write while the first request owns admission',async()=>{
 const f=fixture(),d=deferred<{data:unknown;error:null}>();f.setHandler(()=>d.promise);const first=f.adapter.finalizeProfile(intent,cpf);await tick();assert.deepEqual(await f.adapter.finalizeProfile(intent,cpf),{ok:false,code:'UNAVAILABLE'});assert.equal(f.calls.length,1);d.resolve({data:ack(),error:null});assert((await first).ok);f.adapter.close();
});
test('timeout after dispatch is uncertain and retains write admission until an ignoring port settles',async()=>{
 const f=fixture(),d=deferred<{data:unknown;error:null}>();f.setHandler(()=>d.promise);const first=f.adapter.finalizeProfile(intent,cpf);await tick();f.fire();const r=await first;assert(!r.ok&&r.code==='UNCERTAIN');assert.equal(r.recovery,null);assert.deepEqual(await f.adapter.finalizeProfile(intent,cpf),{ok:false,code:'UNAVAILABLE'});assert.equal(f.calls.length,1);d.resolve({data:ack(),error:null});await tick();await tick();assert.equal(f.reads.length,0);f.adapter.close();
});
test('caller abort before dispatch performs no write; abort after dispatch is uncertain',async()=>{
 const f=fixture(),ac=new AbortController();ac.abort();assert.deepEqual(await f.adapter.finalizeProfile(intent,cpf,ac.signal),{ok:false,code:'UNAVAILABLE'});assert.equal(f.calls.length,0);
 const d=deferred<{data:unknown;error:null}>();f.setHandler(()=>d.promise);const own=new AbortController(),p=f.adapter.finalizeProfile(intent,cpf,own.signal);await tick();own.abort();const r=await p;assert(!r.ok&&r.code==='UNCERTAIN');assert.equal(f.calls.length,1);d.resolve({data:ack(),error:null});f.adapter.close();
});
test('account switch and close suppress late acknowledgements and all registration data',async()=>{
 for(const close of [false,true]){const f=fixture(),d=deferred<{data:unknown;error:null}>();f.setHandler(()=>d.promise);const p=f.adapter.finalizeProfile(intent,cpf);await tick();if(close)f.adapter.close();else f.setCurrent(false);d.resolve({data:ack(),error:null});assert.deepEqual(await p,{ok:false,code:'UNAVAILABLE'});assert.equal(f.reads.length,0);if(!close){f.setCurrent(true);assert.deepEqual(await f.adapter.profileReview(request),{ok:false,code:'UNAVAILABLE'});}f.adapter.close();}
});
test('read admission stays bounded when ports ignore timeout, and close rejects stale snapshots',async()=>{
 const f=fixture(),d=deferred<{data:unknown;error:null}>();f.setHandler(()=>d.promise);const reads=Array.from({length:4},()=>f.adapter.profileReview(request));await tick();f.fire();assert((await Promise.all(reads)).every(r=>!r.ok));assert.deepEqual(await f.adapter.profileReview(request),{ok:false,code:'UNAVAILABLE'});assert.equal(f.calls.length,4);f.adapter.close();d.resolve({data:{request_id:request,state:'complete'},error:null});await tick();assert.equal(f.timers.size,0);
});
test('lease primitives and ports are captured once and cannot be redirected by mutable getters',async()=>{
 const f=fixture();f.adapter.close();const counts=new Map<string,number>(),lease={};
 for(const [key,value]of Object.entries(f.lease))Object.defineProperty(lease,key,{get(){const count=(counts.get(key)??0)+1;counts.set(key,count);return count===1?value:'changed';}});
 const a=createOnboardingReviewAdapter({...f.deps,lease:lease as ReviewLease});assert((await a.profileReview(request)).ok);for(const key of ['userId','sessionKey','onboarding','signupReview'])assert.equal(counts.get(key),1);a.close();
});

test('a valid write acknowledgement survives timeout or caller abort during read reconciliation',async()=>{
 for(const abort of [false,true]){const f=fixture(),reads=deferred<void>();f.blockReads(reads.promise);const ac=new AbortController(),p=f.adapter.finalizeProfile(intent,cpf,ac.signal);await tick();await tick();assert(f.reads.length>0);if(abort)ac.abort();else f.fire();const r=await p;assert(r.ok);assert.equal(r.write,'acknowledged');assert.equal(r.recovery,null);assert.equal(r.accessReloadRequired,true);assert.deepEqual(await f.adapter.finalizeProfile(intent,cpf),{ok:false,code:'UNAVAILABLE'});assert.equal(f.calls.length,1);reads.resolve();await tick();f.adapter.close();}
});
test('company historical receipt survives a slow reconciliation without inventing current access',async()=>{
 const f=fixture(),reads=deferred<void>();f.blockReads(reads.promise);const p=f.adapter.finalizeCompany(companyIntent);await tick();await tick();f.fire();const r=await p;assert(r.ok);assert.equal(r.companyReceipt?.historical,true);assert.equal(r.recovery,null);assert.equal(r.accessReloadRequired,true);reads.resolve();f.adapter.close();
});
test('a known acknowledgement is still suppressed when the owning session is closed',async()=>{
 const f=fixture(),reads=deferred<void>();f.blockReads(reads.promise);const p=f.adapter.finalizeProfile(intent,cpf);await tick();await tick();assert(f.reads.length>0);f.adapter.close();assert.deepEqual(await p,{ok:false,code:'UNAVAILABLE'});reads.resolve();
});
