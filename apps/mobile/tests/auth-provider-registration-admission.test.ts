import test from 'node:test';import assert from 'node:assert/strict';
import {createSupabaseAuthProvider} from '../../../packages/session/src/supabase-auth-provider.ts';
import {createRegistrationHost} from '../src/registration-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
const input={email:'fixture@example.invalid',password:'synthetic-only'},user='00000000-0000-4000-8000-000000000001';
const flush=()=>new Promise<void>(r=>setImmediate(r));
function deferred<T>(){let resolve!:(v:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve:(v:T)=>resolve(v)};}
test('settled body read cannot release admission while reader cancellation is still pending',async()=>{
 const chunk=deferred<ReadableStreamReadResult<Uint8Array>>(),cancel=deferred<void>();let calls=0,cancelled=0,timeout=()=>{};
 const p=createSupabaseAuthProvider({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_fixture',maxPending:1,timeoutMs:1000,now:()=>1000,schedule:fn=>{timeout=fn;return()=>{};},fetch:(async()=>++calls===1?{status:200,redirected:false,url:'',headers:new Headers({'content-type':'application/json'}),body:{getReader:()=>({read:()=>chunk.promise,cancel:()=>{cancelled++;return cancel.promise;},releaseLock:()=>{}})}}:Response.json({id:user})) as typeof fetch});
 try{const first=assert.rejects(p.signUp(input,new AbortController().signal),{code:'auth_unavailable'});await flush();timeout();await first;assert.equal(cancelled,1);chunk.resolve({done:true,value:undefined});await flush();await assert.rejects(p.signUp(input,new AbortController().signal),{code:'auth_unavailable'});assert.equal(calls,1);assert.equal(cancelled,1);cancel.resolve();await flush();assert.deepEqual(await p.signUp(input,new AbortController().signal),{status:'submitted'});assert.equal(calls,2);}finally{cancel.resolve();chunk.resolve({done:true,value:undefined});p.dispose();}
});
test('a late response body cancellation keeps admission until its cleanup promise settles',async()=>{
 const response=deferred<Response>(),cancel=deferred<void>();let calls=0,cancelled=0,read=0,timeout=()=>{};
 const provider=createSupabaseAuthProvider({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_fixture',now:()=>1000,timeoutMs:1000,maxPending:1,schedule:fn=>{timeout=fn;return()=>{};},fetch:(async()=>++calls===1?response.promise:Response.json({id:user})) as typeof fetch});
 try{const first=assert.rejects(provider.signUp(input,new AbortController().signal),{code:'auth_unavailable'});await flush();timeout();await first;
 response.resolve({status:200,redirected:false,url:'',body:{cancel:()=>{cancelled++;return cancel.promise;},getReader:()=>{read++;throw Error('Must not read stale body');}}} as unknown as Response);await flush();assert.equal(cancelled,1);assert.equal(read,0);
 await assert.rejects(provider.signUp(input,new AbortController().signal),{code:'auth_unavailable'});assert.equal(calls,1);cancel.resolve();await flush();assert.deepEqual(await provider.signUp(input,new AbortController().signal),{status:'submitted'});assert.equal(calls,2);
 }finally{cancel.resolve();provider.dispose();}
});
test('registration form host can retry after timeout without dispatching a second pending signup',async()=>{
 const held=deferred<Response>();let calls=0,timeout=()=>{},signIns=0;
 const provider=createSupabaseAuthProvider({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_fixture',now:()=>1000,timeoutMs:1000,maxPending:1,schedule:fn=>{timeout=fn;return()=>{};},fetch:(async()=>++calls===1?held.promise:Response.json({id:user})) as typeof fetch});
 const state:AuthView=Object.freeze({status:'signed-out',userId:null,companyId:null,companyLoading:false,error:null});
 const host=createRegistrationHost({auth:{snapshot:()=>state,currentLease:()=>null,subscribe:()=>()=>{},signIn:async()=>{signIns++;return false;},signOut:async()=>{}},signUp:provider.signUp,createRequestId:()=>user,schedule:()=>()=>{},timeoutMs:5000});
 try{host.bind().onStage('signup');const first=assert.rejects(host.bind().onSignUp(input,new AbortController().signal));await flush();assert.equal(host.snapshot().busy,true);timeout();await first;assert.equal(host.snapshot().busy,false);assert.equal(host.snapshot().stage,'signup');
 await assert.rejects(host.bind().onSignUp(input,new AbortController().signal));assert.equal(calls,1);assert.equal(host.snapshot().profile,null);
 host.bind().onRestartSignup!();await assert.rejects(host.bind().onSignUp(input,new AbortController().signal));assert.equal(calls,1);
 held.resolve(Response.json({id:user}));await flush();host.bind().onRestartSignup!();await host.bind().onSignUp(input,new AbortController().signal);assert.equal(calls,2);assert.equal(signIns,0);assert.equal(host.snapshot().profile,null);assert.equal(host.snapshot().stage,'signup');
 }finally{held.resolve(Response.json({id:user}));host.dispose();provider.dispose();await flush();}
});
