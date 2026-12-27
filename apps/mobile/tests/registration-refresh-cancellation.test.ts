import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistrationHost} from '../src/registration-host.ts';
import type {OnboardingLease} from '../src/onboarding-adapter.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
import type {OnboardingCommand,OnboardingReply} from '../../../packages/chat-client/src/onboarding-rpc.ts';
const id=(n:number)=>'e2250000-0000-4000-8000-'+String(n).padStart(12,'0'),a=id(1),b=id(2),request=id(3),company=id(4);
const signal=()=>new AbortController().signal;
async function flush(){for(let n=0;n<100;n++)await Promise.resolve();}
const deferred=<T>()=>{let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};};
function fixture(){
 let state:AuthView=Object.freeze({status:'signed-out',userId:null,companyId:null,companyLoading:false,error:null}),lease:OnboardingLease|null=null,cycle=0;
 const observers=new Set<()=>void>(),timers=new Set<()=>void>(),calls:{user:string;command:OnboardingCommand;signal:AbortSignal}[]=[];
 const normal=async(user:string,command:OnboardingCommand,_signal:AbortSignal):Promise<OnboardingReply>=>{
  if(command.name==='my_profile_registration')return{data:{profile_id:user,display_name:'Current synthetic profile',registration_state:'approved',identity_state:'unconfirmed'},error:null};
  if(command.name==='my_profile_registration_request')return{data:{request_id:id(10),registration_state:'approved'},error:null};
  if(command.name==='my_company_registration_page')return{data:{request_ids:[request],has_more:false,next_cursor:null},error:null};
  if(command.name==='my_company_registration')return{data:{request_id:request,company_id:company,name:'Synthetic Company',address:'',phone:'',registration_state:'pending',representation_state:'unconfirmed'},error:null};
  throw Error('Unexpected write in refresh fixture');
 };
 let handler=normal;
 const auth={snapshot:()=>state,currentLease:()=>lease,subscribe:(fn:()=>void)=>{observers.add(fn);return()=>{observers.delete(fn);};},signIn:async()=>false,signOut:async()=>{lease=null;state=Object.freeze({...state,status:'signed-out',userId:null});for(const fn of [...observers])fn();}};
 const host=createRegistrationHost({auth,signUp:async()=>{throw Error('No signup in refresh tests');},createRequestId:()=>id(20),schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:1000});
 function authenticate(user=a){lease=Object.freeze({userId:user,sessionKey:'refresh-fixture-'+(++cycle),close:()=>{},onboarding:(command:OnboardingCommand,signal:AbortSignal)=>{calls.push({user,command,signal});return handler(user,command,signal);}});state=Object.freeze({...state,status:'authenticated',userId:user});for(const fn of [...observers])fn();}
 const ready=async()=>{authenticate();await flush();assert.equal(host.snapshot().busy,false);assert.equal(host.snapshot().notice,null);};
 return{host,calls,timers,auth,authenticate,ready,normal,setHandler:(fn:typeof normal)=>{handler=fn;},fire:()=>{for(const fn of [...timers])fn();}};
}
test('pre-aborted explicit refresh performs no I/O or publication and leaves current state unchanged',async()=>{
 const f=fixture();try{await f.ready();const before=f.host.snapshot(),count=f.calls.length,abort=new AbortController();abort.abort();await assert.rejects(f.host.bind().onRefresh(abort.signal),/^Error: Registration unavailable$/);assert.equal(f.host.snapshot(),before);assert.equal(f.calls.length,count);assert.equal(f.timers.size,0);}finally{f.host.dispose();}
});
test('caller abort cancels cooperative recovery, rejects promptly and releases busy/timer',async()=>{
 const f=fixture();try{await f.ready();f.setHandler((user,command,signal)=>command.name==='my_profile_registration'?new Promise((_yes,no)=>{signal.addEventListener('abort',()=>no(Error('Private cancelled port')),{once:true});}):f.normal(user,command,signal));const abort=new AbortController();let result='pending';const p=f.host.bind().onRefresh(abort.signal).then(()=>{result='resolved';},()=>{result='rejected';});await flush();assert.equal(f.host.snapshot().busy,true);const read=f.calls.findLast(c=>c.command.name==='my_profile_registration')!;abort.abort();await flush();assert.equal(read.signal.aborted,true);assert.equal(result,'rejected');assert.equal(f.host.snapshot().busy,false);assert.equal(f.host.snapshot().notice,'unavailable');assert.equal(f.timers.size,0);await p;}finally{f.host.dispose();}
});
test('abort before the queued read microtask starts sends no request and clears busy',async()=>{
 const f=fixture();try{await f.ready();const n=f.calls.length,abort=new AbortController();const p=f.host.bind().onRefresh(abort.signal);const rejected=assert.rejects(p,/Registration unavailable/);abort.abort();await rejected;assert.equal(f.calls.length,n);assert.equal(f.host.snapshot().busy,false);assert.equal(f.timers.size,0);}finally{f.host.dispose();}
});
test('non-cooperative response cannot republish after cancellation or replace a successful newer refresh',async()=>{
 const f=fixture(),held=deferred<OnboardingReply>();try{await f.ready();f.setHandler((u,c,s)=>c.name==='my_profile_registration'?held.promise:f.normal(u,c,s));const abort=new AbortController();let result='pending';const p=f.host.bind().onRefresh(abort.signal).then(()=>{result='resolved';},()=>{result='rejected';});await flush();abort.abort();await flush();assert.equal(result,'rejected');assert.equal(f.host.snapshot().busy,false);f.setHandler(f.normal);await f.host.bind().onRefresh(signal());const latest=f.host.snapshot();let updates=0;const stop=f.host.subscribe(()=>{updates++;});held.resolve({data:{profile_id:a,display_name:'Stale private response',registration_state:'approved',identity_state:'unconfirmed'},error:null});await flush();assert.equal(f.host.snapshot(),latest);assert.equal(updates,0);assert.equal(f.timers.size,0);stop();await p;}finally{held.resolve({data:null,error:null});f.host.dispose();}
});
test('late aborted company page cannot start follow-up detail reads',async()=>{
 const f=fixture(),held=deferred<OnboardingReply>();try{await f.ready();const before=f.calls.length;f.setHandler((u,c,s)=>c.name==='my_company_registration_page'?held.promise:f.normal(u,c,s));const abort=new AbortController();const p=f.host.bind().onRefresh(abort.signal);const rejected=assert.rejects(p,/Registration unavailable/);await flush();abort.abort();await flush();held.resolve({data:{request_ids:[request],has_more:false,next_cursor:null},error:null});await rejected;await flush();assert.equal(f.calls.slice(before).filter(c=>c.command.name==='my_company_registration').length,0);assert.equal(f.host.snapshot().busy,false);assert.equal(f.timers.size,0);}finally{held.resolve({data:null,error:null});f.host.dispose();}
});
test('account replacement and old caller abort cannot cancel, publish or clear the new owner',async()=>{
 const f=fixture(),old=deferred<OnboardingReply>(),fresh=deferred<OnboardingReply>();try{await f.ready();f.setHandler((u,c,s)=>c.name==='my_profile_registration'?(u===a?old.promise:fresh.promise):f.normal(u,c,s));const abort=new AbortController(),pending=f.host.bind().onRefresh(abort.signal),rejected=assert.rejects(pending,/Registration unavailable/);await flush();f.authenticate(b);await flush();const own=f.calls.findLast(c=>c.user===b&&c.command.name==='my_profile_registration')!;assert.equal(f.host.snapshot().busy,true);abort.abort();await rejected;assert.equal(own.signal.aborted,false);assert.equal(f.host.snapshot().busy,true);old.resolve({data:{profile_id:a,display_name:'Old account result',registration_state:'approved',identity_state:'unconfirmed'},error:null});await flush();assert.equal(f.host.snapshot().busy,true);fresh.resolve((await f.normal(b,{name:'my_profile_registration'},signal())));await flush();assert.equal(f.host.snapshot().busy,false);assert.equal(f.host.snapshot().profile?.kind,'profile');assert.equal(f.host.snapshot().notice,null);assert(f.calls.slice(-4).every(c=>c.user===b));}finally{old.resolve({data:null,error:null});fresh.resolve({data:null,error:null});f.host.dispose();}
});
test('failure publication releases ownership before a listener starts a fresh read',async()=>{
 const f=fixture(),held=deferred<OnboardingReply>();try{await f.ready();f.setHandler((u,c,s)=>c.name==='my_profile_registration'?held.promise:f.normal(u,c,s));const abort=new AbortController();let next:Promise<void>|null=null,armed=true;const stop=f.host.subscribe(()=>{if(armed&&!f.host.snapshot().busy&&f.host.snapshot().notice==='unavailable'){armed=false;f.setHandler(f.normal);next=f.host.bind().onRefresh(signal());}});const p=f.host.bind().onRefresh(abort.signal),rejected=assert.rejects(p,/Registration unavailable/);await flush();abort.abort();await flush();assert(next);await next;await rejected;assert.equal(f.host.snapshot().notice,null);assert.equal(f.host.snapshot().busy,false);assert.equal(f.timers.size,0);stop();}finally{held.resolve({data:null,error:null});f.host.dispose();}
});
test('a loading observer can cancel before I/O without overwriting an account activated reentrantly',async()=>{
 const f=fixture();try{await f.ready();const abort=new AbortController(),before=f.calls.length;let armed=true;const stop=f.host.subscribe(()=>{if(armed&&f.host.snapshot().busy){armed=false;abort.abort();f.authenticate(b);}});await assert.rejects(f.host.bind().onRefresh(abort.signal),/Registration unavailable/);await flush();assert.equal(f.host.snapshot().busy,false);assert.equal(f.host.snapshot().notice,null);assert(f.calls.slice(before).every(c=>c.user===b));stop();}finally{f.host.dispose();}
});
test('automatic initial recovery and deadlines remain bounded without caller signal',async()=>{
 const f=fixture(),held=deferred<OnboardingReply>();try{f.setHandler(()=>held.promise);f.authenticate();await flush();assert.equal(f.host.snapshot().busy,true);f.fire();await flush();assert.equal(f.host.snapshot().busy,false);assert.equal(f.host.snapshot().notice,'unavailable');assert.equal(f.timers.size,0);held.resolve({data:null,error:null});await flush();assert.equal(f.host.snapshot().notice,'unavailable');}finally{held.resolve({data:null,error:null});f.host.dispose();}
});
