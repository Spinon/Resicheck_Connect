import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnectedPendingRegistration} from '../src/connected-pending-registration.ts';
import {createRegistrationHost} from '../src/registration-host.ts';
import {AUTH_ERROR_FALLBACK,publicAuthError} from '../../../packages/session/src/public-auth-error.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';

const confirmed=publicAuthError({code:'email_not_confirmed'}),user='f1000000-0000-4000-8000-000000000001',other='f1000000-0000-4000-8000-000000000002';
const publicCodes=['invalid_credentials','email_not_confirmed','otp_expired','over_request_rate_limit','over_email_send_rate_limit','weak_password','session_expired','session_not_found'] as const;
const config={schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',publishableKey:'sb_publishable_local_auth_feedback_only'};
const credentials={email:'synthetic@example.invalid',password:'synthetic-password'};
const signal=()=>new AbortController().signal;
const schedule=(fn:()=>void,ms:number)=>{const timer=setTimeout(fn,ms);return()=>clearTimeout(timer);};
async function wait(check:()=>boolean){for(let n=0;n<100;n++){if(check())return;await new Promise(resolve=>setImmediate(resolve));}throw Error('Injected Auth did not settle');}
function fixture(){
 let code='email_not_confirmed',subject=user,sequence=1,held:((response:Response)=>void)|null=null,hold=false;
 const native:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith('grant_type=password')){
   if(hold)return new Promise<Response>(resolve=>{held=resolve;});
   if(code==='success')return Response.json({access_token:'fixture.auth.token',refresh_token:'fixture-refresh',expires_in:3600,token_type:'bearer',user:{id:subject,role:'authenticated'}});
   return Response.json({error_code:code,message:'Private email/token diagnostic'},{status:400});
  }
  if(url.endsWith('/auth/v1/user'))return Response.json({id:subject,role:'authenticated'});
  if(url.endsWith('/auth/v1/logout?scope=local'))return new Response(null,{status:204});
  if(url.endsWith('/my_profile_registration'))return Response.json({registration_state:'not_started'});
  if(url.endsWith('/my_profile_registration_request'))return Response.json({registration_state:'not_started',request_id:null});
  if(url.endsWith('/my_company_registration_page'))return Response.json({request_ids:[],has_more:false,next_cursor:null});
  throw Error('Outside injected Auth feedback fixture');
 };
 const app=createConnectedPendingRegistration({publicConfig:config,fetch:native,createId:()=> 'f2000000-0000-4000-8000-'+String(++sequence).padStart(12,'0'),now:Date.now,schedule,timeoutMs:1000});
 return{app,setCode(value:string){code=value;},setSubject(value:string){subject=value;},resume(){hold=false;},hold(){hold=true;},hasHeld:()=>held!==null,release(){held?.(Response.json({error_code:'email_not_confirmed'},{status:400}));held=null;}};
}

test('verified provider email_not_confirmed survives caller abort, rebind and lost local form error state',async()=>{
 const f=fixture();try{
  const before=f.app.registration.bind(),controller=new AbortController(),pending=before.onSignIn(credentials,controller.signal);
  // Privacy presentation may unmount Fields and abort its local signal. Auth
  // owns this operation; its sanitized failure must remain observable in host.
  controller.abort();await assert.rejects(pending);const state=f.app.registration.snapshot();
  assert.equal(state.authNotice,confirmed);assert.equal(state.stage,'login');assert.equal(state.busy,false);assert.notEqual(state.scopeKey,before.scopeKey);
  assert.equal(f.app.registration.bind().authNotice,confirmed);assert.equal(f.app.registration.bind().authNotice,confirmed);
  assert.equal(state.profile,null);assert.equal(f.app.auth.currentLease(),null);
  const serialized=JSON.stringify(state);for(const privateText of [credentials.email,credentials.password,'fixture.auth.token','Private email/token diagnostic'])assert(!serialized.includes(privateText));
 }finally{await f.app.dispose();}
});

test('public invalid credentials survive projection and next attempt clears the previous message before completion',async()=>{
 const f=fixture();try{
  await assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));assert.equal(f.app.registration.snapshot().authNotice,confirmed);
  f.setCode('invalid_credentials');await assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));assert.equal(f.app.registration.snapshot().authNotice,publicAuthError({code:'invalid_credentials'}));
  f.hold();const next=assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));await wait(f.hasHeld);assert.equal(f.app.registration.snapshot().authNotice,null);assert.equal(f.app.registration.snapshot().busy,true);f.release();await next;
  assert.equal(f.app.registration.snapshot().authNotice,confirmed);
 }finally{f.release();await f.app.dispose();}
});

test('success, logout, login/signup transition and disposal clear persisted Auth notice',async()=>{
 const f=fixture();try{
  await assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));f.app.registration.bind().onStage('signup');assert.equal(f.app.registration.snapshot().authNotice,null);f.app.registration.bind().onStage('login');assert.equal(f.app.registration.bind().authNotice,null);
  await assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));f.setCode('success');await f.app.registration.bind().onSignIn(credentials,signal());await wait(()=>!f.app.registration.snapshot().busy);assert.equal(f.app.registration.snapshot().authNotice,null);assert.equal(f.app.registration.snapshot().stage,'profile');
  await f.app.auth.signOut();assert.equal(f.app.registration.snapshot().authNotice,null);f.setCode('email_not_confirmed');await assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));f.app.registration.bind().onSignOut();assert.equal(f.app.registration.snapshot().authNotice,null);
 }finally{await f.app.dispose();assert.equal(f.app.registration.snapshot().authNotice,null);}
});

test('late failed response after logout cannot populate a newer login/account state',async()=>{
 const f=fixture();try{
  f.hold();const old=assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));await wait(f.hasHeld);await f.app.auth.signOut();await old;const after=f.app.registration.snapshot();assert.equal(after.authNotice,null);
  f.release();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.app.registration.snapshot(),after);assert.equal(f.app.registration.bind().authNotice,null);
 }finally{f.release();await f.app.dispose();}
});

test('untrusted Auth port strings cannot masquerade as provider codes or leak error details',()=>{
 let state:AuthView={status:'signed-out',userId:null,companyId:null,companyLoading:false,error:null};const listeners=new Set<()=>void>();
 const host=createRegistrationHost({auth:{snapshot:()=>state,currentLease:()=>null,subscribe:listener=>{listeners.add(listener);return()=>{listeners.delete(listener);};},signIn:async()=>false,signOut:async()=>{}},signUp:async()=>({status:'submitted'}),createRequestId:()=>user,schedule,timeoutMs:1000});
 try{
  for(const error of ['email_not_confirmed','Private subject@example.invalid / token xyz',confirmed]){state={...state,error};for(const listener of listeners)listener();assert.equal(host.snapshot().authNotice,error===confirmed?confirmed:AUTH_ERROR_FALLBACK);assert.equal(host.bind().authNotice,host.snapshot().authNotice);}
 }finally{host.dispose();assert.equal(host.snapshot().authNotice,null);}
});

// Actual host/factory modules with a fully synthetic fetch port. These cases
// prove public-message projection and lifecycle, not online Auth or Android.
for(const code of publicCodes)test('factory carries canonical '+code+' through host/rebind and clears it on next login, success and logout',async()=>{
 const f=fixture();try{
  f.setCode(code);await assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));const expected=publicAuthError({code}),state=f.app.registration.snapshot();
  assert.equal(state.authNotice,expected);assert.equal(f.app.registration.bind().authNotice,expected);assert.equal(state.stage,'login');assert.equal(state.profile,null);assert.equal(f.app.auth.currentLease(),null);
  for(const privateText of [credentials.email,credentials.password,'fixture.auth.token','fixture-refresh','Private email/token diagnostic'])assert(!JSON.stringify(state).includes(privateText));
  f.hold();const pending=assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));await wait(f.hasHeld);assert.equal(f.app.registration.snapshot().authNotice,null);assert(f.app.registration.snapshot().busy);f.resume();f.release();await pending;
  f.setCode('success');await f.app.registration.bind().onSignIn(credentials,signal());await wait(()=>!f.app.registration.snapshot().busy);assert.equal(f.app.registration.snapshot().authNotice,null);assert.equal(f.app.auth.snapshot().userId,user);
  await f.app.auth.signOut();assert.equal(f.app.registration.snapshot().authNotice,null);
 }finally{f.resume();f.release();await f.app.dispose();}
});
test('unknown factory error code and private body still yield only the fixed fallback',async()=>{
 const f=fixture();try{f.setCode('private-unrecognized-code');await assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));assert.equal(f.app.registration.snapshot().authNotice,AUTH_ERROR_FALLBACK);assert.equal(f.app.registration.bind().authNotice,AUTH_ERROR_FALLBACK);const state=JSON.stringify(f.app.registration.snapshot());assert(!state.includes('private-unrecognized-code'));assert(!state.includes('Private email/token diagnostic'));assert(!state.includes(credentials.email));assert(!state.includes(credentials.password));}finally{await f.app.dispose();}
});
test('late failed A response after logout and successful B cannot overwrite B notice or identity',async()=>{
 const f=fixture();try{
  f.hold();const old=assert.rejects(f.app.registration.bind().onSignIn(credentials,signal()));await wait(f.hasHeld);await f.app.auth.signOut();await old;
  f.resume();f.setCode('success');f.setSubject(other);await f.app.registration.bind().onSignIn({email:'other-synthetic@example.invalid',password:'other-synthetic-password'},signal());await wait(()=>!f.app.registration.snapshot().busy);const after=f.app.registration.snapshot();assert.equal(f.app.auth.snapshot().userId,other);assert.equal(after.authNotice,null);
  f.release();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.app.registration.snapshot(),after);assert.equal(f.app.auth.snapshot().userId,other);assert.equal(f.app.registration.bind().authNotice,null);assert(!JSON.stringify(after).includes(credentials.password));assert(!JSON.stringify(after).includes('Private email/token diagnostic'));
 }finally{f.resume();f.release();await f.app.dispose();}
});
test('real host re-admits all known messages and rejects raw codes, variants and object-like input without coercion',()=>{
 let state:AuthView={status:'signed-out',userId:null,companyId:null,companyLoading:false,error:null};const listeners=new Set<()=>void>();let reads=0;
 const host=createRegistrationHost({auth:{snapshot:()=>state,currentLease:()=>null,subscribe:listener=>{listeners.add(listener);return()=>{listeners.delete(listener);};},signIn:async()=>false,signOut:async()=>{}},signUp:async()=>({status:'submitted'}),createRequestId:()=>user,schedule,timeoutMs:1000});
 const project=(error:unknown)=>{state={...state,error:error as string|null};for(const listener of listeners)listener();return host.snapshot().authNotice;};
 try{
  for(const code of publicCodes){const canonical=publicAuthError({code});assert.equal(project(canonical),canonical);assert.equal(project(code),AUTH_ERROR_FALLBACK);assert.equal(project(canonical+' '),AUTH_ERROR_FALLBACK);}
  const malicious=Object.create(null);Object.defineProperty(malicious,'message',{get(){reads++;throw Error('Fictitious getter');}});Object.defineProperty(malicious,Symbol.toPrimitive,{get(){reads++;throw Error('Fictitious coercion');}});assert.equal(project(malicious),AUTH_ERROR_FALLBACK);assert.equal(reads,0);assert.equal(project(null),null);
 }finally{host.dispose();}
});
