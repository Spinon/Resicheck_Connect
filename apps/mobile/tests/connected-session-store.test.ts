import test from 'node:test';import assert from 'node:assert/strict';
import {createConnectedPendingRegistration} from '../src/connected-pending-registration.ts';
import {createConnectedMembershipRead} from '../src/connected-membership-read.ts';
import type {SecureSessionRecord,SecureSessionStore} from '../../../packages/session/src/persistent-auth-provider.ts';
import {AUTH_ERROR_FALLBACK,publicAuthError} from '../../../packages/session/src/public-auth-error.ts';
const a='c1000000-0000-4000-8000-000000000001',b='c1000000-0000-4000-8000-000000000002';
const config={schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',publishableKey:'sb_publishable_local_store_admission_only'};
const tick=()=>new Promise<void>(r=>setImmediate(r));
async function wait(fn:()=>boolean){for(let n=0;n<100;n++){if(fn())return;await tick();}throw Error('Injected persistent factory did not settle');}
function fixture(){
 let epoch=0,record:SecureSessionRecord|null=null,sequence=0,revokes=0,holdRefresh=false,release:(()=>void)|null=null;
 const tokens=new Map<string,string>(),refreshes=new Map<string,string>(),saved:SecureSessionRecord[]=[];
 const store:SecureSessionStore={claim:async()=>({epoch:++epoch,record}),save:async(e,value)=>{if(e!==epoch)return false;record={...value};saved.push(record);return true;},clear:async e=>{if(e!==epoch)return false;epoch++;record=null;return true;}};
 const session=(user:string)=>{const token='fixture.access.'+String(++sequence),refresh='fixture-refresh-'+sequence;tokens.set(token,user);refreshes.set(refresh,user);return{access_token:token,refresh_token:refresh,expires_in:3600,token_type:'bearer',user:{id:user,role:'authenticated'}};};
 const native:typeof fetch=async(input,init)=>{
  const path=String(input).slice(config.projectUrl.length),body=init?.body?JSON.parse(String(init.body)):{};
  if(path==='/auth/v1/token?grant_type=password')return Response.json(session(body.email.startsWith('second')?b:a));
  if(path==='/auth/v1/token?grant_type=refresh_token'){const value=session(refreshes.get(body.refresh_token)!);if(holdRefresh){holdRefresh=false;return new Promise<Response>(resolve=>{release=()=>resolve(Response.json(value));});}return Response.json(value);}
  if(path==='/auth/v1/user')return Response.json({id:tokens.get(new Headers(init?.headers).get('authorization')!.slice(7)),role:'authenticated'});
  if(path==='/auth/v1/logout?scope=local'){revokes++;return new Response(null,{status:204});}
  if(path==='/rest/v1/rpc/my_profile_registration')return Response.json({registration_state:'not_started'});
  if(path==='/rest/v1/rpc/my_profile_registration_request')return Response.json({registration_state:'not_started',request_id:null});
  if(path==='/rest/v1/rpc/my_company_registration_page')return Response.json({request_ids:[],has_more:false,next_cursor:null});
  throw Error('Outside injected persistent session test');
 };
 const deps={publicConfig:config,fetch:native,sessionStore:store,createId:()=> 'c2000000-0000-4000-8000-'+String(++sequence).padStart(12,'0'),now:Date.now,schedule:(fn:()=>void,ms:number)=>{const timer=setTimeout(fn,ms);return()=>clearTimeout(timer);},timeoutMs:1000};
 return{deps,saved,record:()=>record,revokes:()=>revokes,hold(){holdRefresh=true;},held:()=>release!==null,release(){release?.();release=null;}};
}

for(const create of [createConnectedPendingRegistration,createConnectedMembershipRead]){
 test(create.name+': verified email confirmation code survives wrapping, while a forged storage code stays generic',async()=>{
  const f=fixture();let requests=0;
  const native:typeof fetch=async()=>{requests++;return Response.json({error_code:'email_not_confirmed',message:'Private provider diagnostic'},{status:400});};
  const unconfirmed=create({...f.deps,fetch:native});try{assert.equal(await unconfirmed.auth.signIn('first@example.invalid','fixture-password'),false);assert.equal(unconfirmed.registration.snapshot().authNotice,publicAuthError({code:'email_not_confirmed'}));assert.equal(requests,1);assert(!JSON.stringify(unconfirmed.registration.snapshot()).includes('Private provider'));}finally{await unconfirmed.dispose();}
  requests=0;const unavailable=create({...f.deps,fetch:native,sessionStore:{claim:async()=>{throw{code:'email_not_confirmed',message:'Private storage diagnostic'};},save:async()=>true,clear:async()=>true}});
  try{assert.equal(await unavailable.auth.signIn('first@example.invalid','fixture-password'),false);assert.equal(unavailable.registration.snapshot().authNotice,AUTH_ERROR_FALLBACK);assert.equal(requests,0);}finally{await unavailable.dispose();}
 });
 test(create.name+': recreated owner restores only refresh token through normal Auth bind and explicit logout deletes recovery',async()=>{
  const f=fixture(),first=create(f.deps);assert(await first.auth.signIn('first@example.invalid','fixture-password'));await wait(()=>!first.registration.snapshot().busy);const token=f.record()?.refreshToken;assert(token);await first.dispose();assert.equal(f.revokes(),0);assert.equal(first.auth.currentLease(),null);assert.equal(f.record()?.refreshToken,token);
  const next=create(f.deps);try{assert(await next.restoreSession());await wait(()=>!next.registration.snapshot().busy);assert.equal(next.auth.snapshot().userId,a);assert.notEqual(f.record()?.refreshToken,token);assert.equal(next.auth.snapshot().companyId,null);const result=await next.auth.signOut();assert.equal(result.remoteConfirmed,true);assert.equal(result.localCleared,true);assert.equal(f.record(),null);assert.equal(await next.restoreSession(),false);}finally{await next.dispose();}
  assert.equal(f.revokes(),1);for(const value of f.saved){assert.deepEqual(Object.keys(value).sort(),['projectRef','refreshToken','schemaVersion','userId']);assert(!JSON.stringify(value).includes('fixture-password'));}
 });
 test(create.name+': empty installation has no failure and logout cancels pending restore without resurrection',async()=>{
  const f=fixture(),empty=create(f.deps);assert.equal(await empty.restoreSession(),false);assert.equal(empty.auth.snapshot().error,null);assert.equal(empty.registration.snapshot().authNotice,null);await empty.dispose();
  const first=create(f.deps);assert(await first.auth.signIn('first@example.invalid','fixture-password'));await first.dispose();const restoring=create(f.deps);try{f.hold();const pending=restoring.restoreSession();await wait(f.held);const result=await restoring.auth.signOut();assert.equal(result.localCleared,true);assert.equal(await pending,false);assert.equal(f.record(),null);f.release();await tick();assert.equal(restoring.auth.currentLease(),null);assert.equal(f.record(),null);}finally{f.release();await restoring.dispose();}
 });
 test(create.name+': new account replaces recovery and a disposed old owner cannot clear it',async()=>{
  const f=fixture(),old=create(f.deps);assert(await old.auth.signIn('first@example.invalid','fixture-password'));await old.dispose();const current=create(f.deps);try{assert(await current.auth.signIn('second@example.invalid','fixture-password'));assert.equal(f.record()?.userId,b);await old.auth.signOut();assert.equal(f.record()?.userId,b);assert.equal(await current.restoreSession(),false);}finally{await current.auth.signOut();await current.dispose();}
 });
}
