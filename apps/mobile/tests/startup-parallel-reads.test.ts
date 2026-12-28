import test from 'node:test';import assert from 'node:assert/strict';
import {createOnboardingAdapter,type OnboardingLease} from '../src/onboarding-adapter.ts';
import {createMembershipHost,type MembershipLease} from '../src/membership-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';import type {OnboardingReply} from '../../../packages/chat-client/src/onboarding-rpc.ts';
const user='00000000-0000-4000-8000-000000000001',company='00000000-0000-4000-8000-000000000002',rid=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ok=(data:unknown):OnboardingReply=>({data,error:null}),profile=()=>({profile_id:user,display_name:'Synthetic person',registration_state:'approved',identity_state:'unconfirmed'}),status=(id:string)=>({request_id:id,company_id:company,name:'Synthetic company '+id.slice(-1),address:'',phone:'',registration_state:'pending',representation_state:'unconfirmed'});
function deferred<T>(){let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};}const flush=async()=>{for(let i=0;i<80;i++)await Promise.resolve();};

test('recovery starts independent subject reads together and joins bounded company statuses in cursor order',async()=>{
 const calls:string[]=[],initial=new Map(['my_profile_registration','my_profile_registration_request','my_company_registration_page'].map(k=>[k,deferred<OnboardingReply>()])),statuses=new Map([rid(1),rid(2)].map(k=>[k,deferred<OnboardingReply>()]));
 const lease:OnboardingLease={userId:user,sessionKey:'synthetic-parallel',close(){},onboarding:async c=>{calls.push(c.name);return c.name==='my_company_registration'?statuses.get(c.params.p_request)!.promise:initial.get(c.name)!.promise;}};
 const api=createOnboardingAdapter(lease,()=>{throw Error('Read must not create an intent');});let settled=false;const result=api.load(new AbortController().signal).then(v=>{settled=true;return v;});
 assert.deepEqual(calls,['my_profile_registration','my_profile_registration_request','my_company_registration_page']);
 initial.get('my_company_registration_page')!.resolve(ok({request_ids:[rid(1),rid(2)],has_more:false,next_cursor:null}));await flush();assert.equal(calls.filter(x=>x==='my_company_registration').length,2);assert.equal(settled,false);
 statuses.get(rid(2))!.resolve(ok(status(rid(2))));initial.get('my_profile_registration_request')!.resolve(ok({request_id:rid(9),registration_state:'approved'}));await flush();assert.equal(settled,false);
 initial.get('my_profile_registration')!.resolve(ok(profile()));statuses.get(rid(1))!.resolve(ok(status(rid(1))));const recovered=await result;
 assert.deepEqual(recovered.companyRequestIds,[rid(1),rid(2)]);assert.deepEqual(recovered.companies.map(c=>c.name),['Synthetic company 1','Synthetic company 2']);assert.equal(calls.length,5);
});

test('mismatched registration replies still fail without committing an intention',async()=>{
 const writes:string[]=[],lease:OnboardingLease={userId:user,sessionKey:'synthetic-mismatch',close(){},onboarding:async c=>{
  if(c.name==='my_profile_registration')return ok(profile());if(c.name==='my_profile_registration_request')return ok({request_id:rid(9),registration_state:'rejected'});if(c.name==='my_company_registration_page')return ok({request_ids:[],has_more:false,next_cursor:null});writes.push(c.name);return ok(null);
 }};
 const api=createOnboardingAdapter(lease,()=>rid(10));await assert.rejects(api.load(new AbortController().signal));await assert.rejects(api.withdrawProfile(new AbortController().signal));assert.deepEqual(writes,[]);
});

test('aborted parallel company reads cannot return a partial or late recovery',async()=>{
 const ac=new AbortController(),pending=deferred<OnboardingReply>();let requests=0;
 const lease:OnboardingLease={userId:user,sessionKey:'synthetic-abort',close(){},onboarding:async c=>{if(c.name==='my_profile_registration')return ok(profile());if(c.name==='my_profile_registration_request')return ok({request_id:rid(9),registration_state:'approved'});if(c.name==='my_company_registration_page')return ok({request_ids:[rid(1),rid(2)],has_more:false,next_cursor:null});if(c.name!=='my_company_registration')throw Error('Unexpected command during startup recovery');requests++;assert(typeof c.params.p_request==='string');return requests===1?ok(status(c.params.p_request)):pending.promise;}};
 const result=createOnboardingAdapter(lease,()=>rid(10)).load(ac.signal);await flush();assert.equal(requests,2);ac.abort();pending.resolve(ok(status(rid(2))));await assert.rejects(result);
});

function membershipFixture(){
 const membership=deferred<{data:unknown;error:null}|{data:null;error:{code:string}}>(),employer=deferred<{data:unknown;error:null}>(),calls:string[]=[];let employerSignal:AbortSignal|undefined;
 const state:AuthView={status:'authenticated',userId:user,companyId:null,companyLoading:false,error:null};
 const lease:MembershipLease={userId:user,sessionKey:'synthetic-member-parallel',close(){},membership:async c=>{calls.push(c.name);return membership.promise;},staffEmployer:async signal=>{calls.push('employer');employerSignal=signal;return employer.promise;}};
 const auth={snapshot:()=>state,currentLease:()=>lease,subscribe:()=>()=>{},signOut:async()=>undefined},gate={matches:()=>true,subscribe:()=>()=>{}};
 const host=createMembershipHost({auth,gate,schedule:()=>()=>{},timeoutMs:1000});
 return{host,calls,membership,employer,employerSignal:()=>employerSignal,page:()=>({items:[{company_id:company,name:'Synthetic company',address:'',phone:'',role:'manager',state:'active',conversation_id:null}],has_more:false,next_cursor:null})};
}

test('membership page publishes authorized roles before the optional own-employer hint settles',async()=>{
 const f=membershipFixture();try{await flush();assert.deepEqual(new Set(f.calls),new Set(['my_connect_memberships','employer']));f.membership.resolve({data:f.page(),error:null});await flush();assert.equal(f.host.snapshot().members.length,1);assert.equal(f.host.snapshot().busy,false);assert.deepEqual(f.host.snapshot().staffEmployer,{state:'unknown'});f.employer.resolve({data:{state:'none'},error:null});await flush();assert.equal(f.host.snapshot().members.length,1);assert.deepEqual(f.host.snapshot().staffEmployer,{state:'none'});assert.equal(f.host.snapshot().busy,false);}finally{f.host.dispose();}
});

test('failed primary membership read is not held by an uncooperative employer hint',async()=>{
 const f=membershipFixture();try{await flush();f.membership.resolve({data:null,error:{code:'NOT_ALLOWED'}});await flush();assert.equal(f.host.snapshot().stage,'unavailable');assert.equal(f.host.snapshot().busy,false);assert.equal(f.host.snapshot().members.length,0);assert.equal(f.employerSignal()?.aborted,true);f.employer.resolve({data:{state:'none'},error:null});await flush();assert.equal(f.host.snapshot().stage,'unavailable');}finally{f.host.dispose();}
});

test('suspension retires both parallel reads and late responses cannot restore private roles',async()=>{
 const f=membershipFixture();try{await flush();f.host.suspend();assert.equal(f.employerSignal()?.aborted,true);f.membership.resolve({data:f.page(),error:null});f.employer.resolve({data:{state:'none'},error:null});await flush();assert.equal(f.host.snapshot().stage,'paused');assert.equal(f.host.snapshot().members.length,0);assert.equal(f.host.snapshot().context,null);assert.equal(f.host.snapshot().staffEmployer,undefined);}finally{f.host.dispose();}
});

test('invalid employer hint remains unknown rather than allowing another staff request',async()=>{
 const f=membershipFixture();try{await flush();f.membership.resolve({data:f.page(),error:null});f.employer.resolve({data:{state:'none',extra:'untrusted'},error:null});await flush();assert.equal(f.host.snapshot().stage,'ready');assert.deepEqual(f.host.snapshot().staffEmployer,{state:'unknown'});assert.equal(f.host.snapshot().members.length,1);}finally{f.host.dispose();}
});

test('ten-request page stays below transport capacity while the two other initial reads are held',async()=>{
 const ids=Array.from({length:10},(_,i)=>rid(30+i)),pending=new Map(ids.map(id=>[id,deferred<OnboardingReply>()])),heldProfile=deferred<OnboardingReply>(),heldRequest=deferred<OnboardingReply>();
 let active=0,peak=0;const started:string[]=[];
 const lease:OnboardingLease={userId:user,sessionKey:'synthetic-capacity',close(){},onboarding:async c=>{
  active++;peak=Math.max(peak,active);assert(active<=8,'Concrete transport slot budget exceeded');
  try{if(c.name==='my_profile_registration')return await heldProfile.promise;if(c.name==='my_profile_registration_request')return await heldRequest.promise;if(c.name==='my_company_registration_page')return ok({request_ids:ids,has_more:false,next_cursor:null});assert(c.name==='my_company_registration');started.push(c.params.p_request);return await pending.get(c.params.p_request)!.promise;}finally{active--;}
 }};
 const result=createOnboardingAdapter(lease,()=>rid(90)).load(new AbortController().signal);await flush();assert.equal(started.length,4);
 for(const id of ids.slice(0,4))pending.get(id)!.resolve(ok(status(id)));await flush();assert.equal(started.length,8);
 for(const id of ids.slice(4,8))pending.get(id)!.resolve(ok(status(id)));await flush();assert.equal(started.length,10);
 for(const id of ids.slice(8))pending.get(id)!.resolve(ok(status(id)));heldProfile.resolve(ok(profile()));heldRequest.resolve(ok({request_id:rid(9),registration_state:'approved'}));
 assert.deepEqual((await result).companyRequestIds,ids);assert(peak<=6);assert.equal(active,0);
});

test('failed recovery cancels sibling read signals without cancelling the caller or committing data',async()=>{
 const parent=new AbortController(),signals:AbortSignal[]=[];
 const lease:OnboardingLease={userId:user,sessionKey:'synthetic-sibling-failure',close(){},onboarding:async(c,signal)=>{
  signals.push(signal);if(c.name==='my_profile_registration')throw Error('Synthetic read failure');return new Promise(resolve=>signal.addEventListener('abort',()=>resolve(ok({registration_state:'not_started',request_id:null})),{once:true}));
 }};
 const api=createOnboardingAdapter(lease,()=>rid(99));await assert.rejects(api.load(parent.signal));await flush();assert.equal(parent.signal.aborted,false);assert(signals.length===3&&signals.every(s=>s.aborted));await assert.rejects(api.withdrawProfile(new AbortController().signal));
});
