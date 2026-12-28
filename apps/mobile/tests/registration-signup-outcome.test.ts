import test from 'node:test';import assert from 'node:assert/strict';
import {createRegistrationHost} from '../src/registration-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
const credentials={email:'fixture@example.invalid',password:'synthetic-private-password'};
const signal=()=>new AbortController().signal,flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const deferred=<T>()=>{let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};};
function setup(signUp:(input:typeof credentials,signal:AbortSignal)=>Promise<unknown>=async()=>({status:'submitted'})){
  let state:AuthView=Object.freeze({status:'signed-out',userId:null,companyId:null,companyLoading:false,error:null}),signIns=0,dispatches=0;
  const listeners=new Set<()=>void>(),timers=new Set<()=>void>();
  const emit=()=>{for(const f of [...listeners])f();};
  const auth={snapshot:()=>state,currentLease:()=>null,subscribe:(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};},signIn:async()=>{signIns++;return false;},signOut:async()=>{state=Object.freeze({...state,status:'signed-out',userId:null});emit();}};
  const host=createRegistrationHost({auth,signUp:async(input,s)=>{dispatches++;return signUp(input,s);},createRequestId:()=>{throw Error('No profile request expected');},schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:200});
  host.bind().onStage('signup');
  return{host,auth,emit,timeout:()=>{for(const f of [...timers])f();},counts:()=>({dispatches,signIns,timers:timers.size}),swap:()=>{state=Object.freeze({...state,status:'blocked',error:'unavailable'});emit();}};
}
test('submitted generic receipt survives fresh bind/remount and redundant Auth emit without retaining credentials',async()=>{
  const s=setup();await s.host.bind().onSignUp(credentials,signal());const snapshot=s.host.snapshot();
  assert.equal(snapshot.signupOutcome,'submitted');assert.equal(snapshot.busy,false);assert.equal(s.host.bind().signupOutcome,'submitted');
  s.emit();assert.equal(s.host.snapshot(),snapshot);assert.equal(s.host.bind().signupOutcome,'submitted');
  await assert.rejects(s.host.bind().onSignUp(credentials,signal()),/^Error: Registration unavailable$/);assert.equal(s.counts().dispatches,1);
  assert.equal(s.counts().signIns,0);assert.equal(snapshot.profile,null);
  const serialized=JSON.stringify(s.host.snapshot());for(const secret of [credentials.email,credentials.password,'accessToken','refreshToken'])assert(!serialized.includes(secret));
  s.host.dispose();assert.equal(s.host.snapshot().signupOutcome,null);
});
test('explicit restart rotates scope and permits a new submission; stale callbacks cannot restart it',async()=>{
  const s=setup();await s.host.bind().onSignUp(credentials,signal());const old=s.host.bind(),scope=old.scopeKey;
  old.onRestartSignup!();assert.equal(s.host.snapshot().signupOutcome,null);assert.notEqual(s.host.snapshot().scopeKey,scope);assert.equal(s.counts().dispatches,1);
  const fresh=s.host.snapshot();old.onRestartSignup!();assert.equal(s.host.snapshot(),fresh);
  await assert.rejects(old.onSignUp(credentials,signal()));await s.host.bind().onSignUp(credentials,signal());assert.equal(s.counts().dispatches,2);s.host.dispose();
});
test('timeout after dispatch records uncertain and a late submitted reply cannot overwrite an explicit new attempt',async()=>{
  const held=deferred<unknown>();let first=true;const s=setup(async()=>first?(first=false,held.promise):({status:'submitted'}));
  const pending=assert.rejects(s.host.bind().onSignUp(credentials,signal()));await flush();s.timeout();await pending;
  assert.equal(s.host.snapshot().signupOutcome,'uncertain');assert.equal(s.host.snapshot().busy,false);await assert.rejects(s.host.bind().onSignUp(credentials,signal()));
  s.host.bind().onRestartSignup!();await s.host.bind().onSignUp(credentials,signal());const newer=s.host.snapshot();held.resolve({status:'submitted'});await flush();assert.equal(s.host.snapshot(),newer);s.host.dispose();
});
test('abort after dispatch and invalid provider receipts yield uncertainty, not submitted',async()=>{
  const held=deferred<unknown>(),s=setup(()=>held.promise),ac=new AbortController();const pending=assert.rejects(s.host.bind().onSignUp(credentials,ac.signal));await flush();ac.abort();await pending;
  assert.equal(s.host.bind().signupOutcome,'uncertain');held.resolve({status:'submitted'});await flush();assert.equal(s.host.snapshot().signupOutcome,'uncertain');s.host.dispose();
  for(const reply of [null,{}, {status:'other'}]){const f=setup(async()=>reply);await assert.rejects(f.host.bind().onSignUp(credentials,signal()));assert.equal(f.host.snapshot().signupOutcome,'uncertain');f.host.dispose();}
});
test('preabort, validation failure and predispatch cancellation leave no outcome or dispatched request',async()=>{
  const s=setup(),ac=new AbortController();ac.abort();await assert.rejects(s.host.bind().onSignUp(credentials,ac.signal));
  await assert.rejects(s.host.bind().onSignUp({...credentials,email:'invalid'},signal()));
  const stop=s.host.subscribe(()=>{if(s.host.snapshot().busy)s.timeout();});await assert.rejects(s.host.bind().onSignUp(credentials,signal()));stop();
  assert.equal(s.host.snapshot().signupOutcome,null);assert.equal(s.host.snapshot().busy,false);assert.equal(s.counts().dispatches,0);s.host.dispose();
});
test('credential getters changing stage or throwing are rejected before provider dispatch',async()=>{
  const s=setup();await assert.rejects(s.host.bind().onSignUp({get email(){s.host.bind().onStage('login');return credentials.email;},password:credentials.password},signal()));
  assert.equal(s.host.snapshot().stage,'login');assert.equal(s.counts().dispatches,0);assert.equal(s.host.snapshot().signupOutcome,null);
  s.host.bind().onStage('signup');await assert.rejects(s.host.bind().onSignUp({get email():string{throw Error('private');},password:credentials.password},signal()),/^Error: Registration unavailable$/);s.host.dispose();
});
test('Auth change during pending provider or status getter never publishes a receipt into the new scope',async()=>{
  const held=deferred<unknown>(),s=setup(()=>held.promise),pending=assert.rejects(s.host.bind().onSignUp(credentials,signal()));await flush();s.swap();await pending;
  held.resolve({status:'submitted'});await flush();assert.equal(s.host.snapshot().signupOutcome,null);assert.equal(s.host.snapshot().stage,'login');s.host.dispose();
  let host:ReturnType<typeof createRegistrationHost>;const f=setup(async()=>({get status(){host.bind().onSignOut();return 'submitted';}}));host=f.host;
  await assert.rejects(host.bind().onSignUp(credentials,signal()));assert.equal(host.snapshot().signupOutcome,null);assert.equal(host.snapshot().stage,'login');host.dispose();
});
test('finish precedes receipt publication: input cleanup abort preserves submitted and reentrant restart can submit',async()=>{
  const s=setup(),ac=new AbortController();let once=false,second:Promise<void>|null=null;
  s.host.subscribe(()=>{if(!once&&s.host.snapshot().signupOutcome==='submitted'){once=true;ac.abort();s.host.bind().onRestartSignup!();second=s.host.bind().onSignUp(credentials,signal());}});
  await s.host.bind().onSignUp(credentials,ac.signal);await second;
  assert.equal(s.counts().dispatches,2);assert.equal(s.host.snapshot().signupOutcome,'submitted');assert.equal(s.host.snapshot().busy,false);assert.equal(s.counts().timers,0);s.host.dispose();
});
test('login transition, logout, Auth change and new host never inherit another signup receipt',async()=>{
  const s=setup();await s.host.bind().onSignUp(credentials,signal());s.host.bind().onStage('signup');assert.equal(s.host.snapshot().signupOutcome,'submitted');
  s.host.bind().onStage('login');assert.equal(s.host.snapshot().signupOutcome,null);s.host.bind().onStage('signup');await s.host.bind().onSignUp(credentials,signal());
  s.host.bind().onSignOut();assert.equal(s.host.snapshot().signupOutcome,null);s.host.dispose();
  const fresh=setup();assert.equal(fresh.host.snapshot().signupOutcome,null);fresh.host.dispose();
});
