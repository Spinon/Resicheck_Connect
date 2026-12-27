import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSupabaseAuthProvider} from '../../../packages/session/src/supabase-auth-provider.ts';
import {AUTH_DIAGNOSTIC_ORIGIN as origin} from '../src/auth-diagnostic-http.ts';
import {createBasicTextFetch} from '../src/basic-text-http.ts';
import {createPendingRegistrationFetch} from '../src/pending-registration-http.ts';
import {createRegistrationHost,type PasswordResetPort} from '../src/registration-host.ts';
import {pendingRegistrationPresentation} from '../src/pending-registration-presentation.ts';
import {validateNewPassword} from '../src/registration-forms.ts';

const key='sb_publishable_'+randomUUID(),email='person@example.invalid';
const schedule=(fn:()=>void,ms:number)=>{const timer=setTimeout(fn,ms);return()=>clearTimeout(timer);};
const live=()=>new AbortController().signal;
const refuse=(status:number,error_code:string)=>Response.json({error_code},{status});
const session=()=>Response.json({access_token:'aaa.bbb.ccc',refresh_token:'refresh',expires_in:3600,token_type:'bearer',user:{id:randomUUID(),role:'authenticated'}});
function provider(answer:(path:string,init:RequestInit)=>Response|Promise<Response>){
 return createSupabaseAuthProvider({projectUrl:origin,publishableKey:key,now:Date.now,timeoutMs:5000,schedule,
  fetch:createBasicTextFetch(async(url,init)=>answer(String(url).slice(origin.length),init!),key)});
}

test('every answer to a reset request gives the same receipt; only a lost connection fails',async()=>{
 for(const answer of [()=>Response.json({}),()=>refuse(429,'over_email_send_rate_limit'),()=>refuse(500,'unexpected_failure'),()=>refuse(400,'validation_failed')]){
  const auth=provider(answer);
  assert.deepEqual(await auth.passwordReset.request(email,live()),{status:'submitted'});auth.dispose();
 }
 const offline=provider(()=>{throw Error('offline');});
 await assert.rejects(offline.passwordReset.request(email,live()));offline.dispose();
});

test('leaving while the code is being checked ends the late session without changing the password',async()=>{
 const calls:string[]=[];let release=(_:Response)=>{};
 const auth=provider((path,init)=>{calls.push(init.method+' '+path);return path.endsWith('/verify')?new Promise(done=>{release=done;}):new Response(null,{status:204});});
 auth.passwordReset.useCode(email);
 const pending=auth.passwordReset.confirm({code:'123456',password:'nova-senha'},live());
 await new Promise(done=>setTimeout(done));auth.passwordReset.cancel();release(session());
 await assert.rejects(pending);
 assert.deepEqual(calls,['POST /auth/v1/verify','POST /auth/v1/logout?scope=local']);auth.dispose();
});

test('the HTTP boundary admits only the exact reset requests',async()=>{
 let sent=0;const send=createPendingRegistrationFetch(async()=>{sent++;return Response.json({});},key);
 const call=(route:string,method:string,body:object,bearer=false)=>send(origin+'/auth/v1'+route,{method,body:JSON.stringify(body),signal:live(),redirect:'error',credentials:'omit',
  headers:{apikey:key,accept:'application/json','content-type':'application/json',...(bearer?{authorization:'Bearer aaa.bbb.ccc'}:{})}});
 await call('/recover','POST',{email});
 await call('/verify','POST',{type:'recovery',email,token:'123456'});
 await call('/user','PUT',{password:'nova-senha'},true);
 assert.equal(sent,3);
 for(const attempt of [
  ()=>call('/recover','POST',{email,redirect_to:'https://other.invalid'}),
  ()=>call('/recover?redirect_to=https://other.invalid','POST',{email}),
  ()=>call('/verify','POST',{type:'signup',email,token:'123456'}),
  ()=>call('/user','PUT',{password:'nova-senha',email:'other@example.invalid'},true),
  ()=>call('/user','PUT',{data:{role:'admin'}},true),
  ()=>call('/user','PUT',{password:'nova-senha'}),
  ()=>call('/recover','PUT',{email}),
 ])await assert.rejects(attempt);
 assert.equal(sent,3);
});

function host(passwordReset?:PasswordResetPort){
 const state=Object.freeze({status:'signed-out' as const,userId:null,companyId:null,companyLoading:false,error:null});
 const made=createRegistrationHost({auth:{snapshot:()=>state,currentLease:()=>null,subscribe:()=>()=>{},signIn:async()=>false,signOut:async()=>{}},
  signUp:async()=>{},passwordReset,createRequestId:randomUUID,schedule,timeoutMs:5000});
 return{made,screen:()=>pendingRegistrationPresentation(made.bind())};
}

test('the screens keep the step, never the address, and end with a normal sign-in',async()=>{
 let accepted=false,cancelled=0,outcome:string|null='otp_expired';
 const {made,screen}=host({request:async()=>{},useCode:()=>{},codeAccepted:()=>accepted,cancel:()=>{cancelled++;},
  confirm:async()=>{if(outcome)throw {code:outcome};}});
 screen().onStage('forgot-password');
 await screen().onForgotPassword!(email,live());
 assert.equal(screen().stage,'reset-password');assert.match(screen().resetNotice!,/^Se houver uma conta/);
 assert(!JSON.stringify(made.snapshot()).includes(email));
 const input={code:'123 456',password:'nova-senha'};
 await screen().onResetPassword!(input,live());
 assert.equal(screen().resetStep,'code');assert.match(screen().resetNotice!,/incorreto ou vencido/);
 accepted=true;outcome='weak_password';await screen().onResetPassword!(input,live());
 assert.equal(screen().resetStep,'password');assert.match(screen().resetNotice!,/mais forte/);
 outcome=null;await screen().onResetPassword!({code:'',password:'outra-senha'},live());
 assert.equal(screen().resetStep,'changed');assert.equal(screen().resetNotice,null);
 const before=cancelled;screen().onStage('login');
 assert.equal(screen().stage,'login');assert.equal(cancelled,before+1);made.dispose();
});

test('without a reset port the entry is not offered',()=>{
 const {made,screen}=host();
 assert.equal(screen().onForgotPassword,undefined);screen().onStage('forgot-password');assert.equal(screen().stage,'login');made.dispose();
});

test('new password follows the byte limit of the server',()=>{
 assert.equal(validateNewPassword({code:'123 456',password:'é'.repeat(36)},true).ok,true);
 assert.equal(validateNewPassword({code:'123456',password:'é'.repeat(37)},true).ok,false);
 assert.equal(validateNewPassword({code:'12345',password:'nova-senha'},true).ok,false);
 assert.equal(validateNewPassword({code:'',password:'nova-senha'},false).ok,true);
});
