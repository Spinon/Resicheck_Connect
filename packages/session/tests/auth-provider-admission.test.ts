import test from 'node:test';import assert from 'node:assert/strict';
import {createSupabaseAuthProvider} from '../src/supabase-auth-provider.ts';
const credentials={email:'fixture@example.invalid',password:'synthetic-only'},user='00000000-0000-4000-8000-000000000001';
const response=()=>Response.json({id:user});
const flush=()=>new Promise<void>(r=>setImmediate(r));
function deferred<T>(){let resolve!:(v:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve:(v:T)=>resolve(v)};}
function fixture(mode:'fetch'|'body'='fetch'){
 const held=deferred<Response>(),chunk=deferred<ReadableStreamReadResult<Uint8Array>>(),timers=new Set<()=>void>();let calls=0,reads=0,cancels=0;const signals:AbortSignal[]=[];
 const body={read:()=>{reads++;return chunk.promise;},cancel:async()=>{cancels++;},releaseLock:()=>{}};
 const provider=createSupabaseAuthProvider({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_fixture',maxPending:1,timeoutMs:1000,now:()=>1000,schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},fetch:(async(_url,init)=>{
  signals.push(init!.signal as AbortSignal);calls++;if(calls>1)return response();
  return mode==='fetch'?held.promise:{status:200,redirected:false,url:'',headers:new Headers({'content-type':'application/json'}),body:{getReader:()=>body}} as Response;
 }) as typeof fetch});
 return{provider,calls:()=>calls,reads:()=>reads,cancels:()=>cancels,signals,timeout:()=>{for(const f of [...timers])f();},release:()=>{held.resolve(response());chunk.resolve({done:true,value:undefined});},close:async()=>{provider.dispose();held.resolve(response());chunk.resolve({done:true,value:undefined});await flush();}};
}
test('signup timeout keeps a noncooperative fetch admitted until it actually settles',async()=>{
 const f=fixture();try{const first=assert.rejects(f.provider.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});await flush();assert.equal(f.calls(),1);f.timeout();await first;assert.equal(f.signals[0].aborted,true);
 await assert.rejects(f.provider.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});assert.equal(f.calls(),1);
 f.release();await flush();assert.deepEqual(await f.provider.signUp(credentials,new AbortController().signal),{status:'submitted'});assert.equal(f.calls(),2);
 }finally{await f.close();}
});
test('external abort holds the same admission across different auth endpoints',async()=>{
 const f=fixture(),ac=new AbortController();try{const first=assert.rejects(f.provider.signIn(credentials,ac.signal),{code:'auth_unavailable'});await flush();ac.abort();await first;
 await assert.rejects(f.provider.refresh('synthetic-refresh',new AbortController().signal),{code:'auth_unavailable'});assert.equal(await f.provider.revoke({userId:user,accessToken:'synthetic.access',refreshToken:'synthetic-refresh',expiresAt:31000},new AbortController().signal),false);assert.equal(f.calls(),1);
 f.release();await flush();assert.deepEqual(await f.provider.signUp(credentials,new AbortController().signal),{status:'submitted'});
 }finally{await f.close();}
});
test('timeout during an uncooperative body read does not free a fetch slot early',async()=>{
 const f=fixture('body');try{const first=assert.rejects(f.provider.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});await flush();assert.equal(f.reads(),1);f.timeout();await first;
 await assert.rejects(f.provider.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});assert.equal(f.calls(),1);assert(f.cancels()>0);
 f.release();await flush();assert.deepEqual(await f.provider.signUp(credentials,new AbortController().signal),{status:'submitted'});
 }finally{await f.close();}
});
test('late rejection settles admission without publishing or leaking details',async()=>{
 let calls=0,reject!:(e:unknown)=>void,timeout=()=>{};
 const provider=createSupabaseAuthProvider({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_fixture',maxPending:1,timeoutMs:1000,now:()=>1000,schedule:fn=>{timeout=fn;return()=>{};},fetch:(async()=>{calls++;if(calls===1)return new Promise((_r,j)=>{reject=j;});return response();}) as typeof fetch});
 try{const first=assert.rejects(provider.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});await flush();timeout();await first;await assert.rejects(provider.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});assert.equal(calls,1);reject(Error('PRIVATE_DETAIL'));await flush();assert.deepEqual(await provider.signUp(credentials,new AbortController().signal),{status:'submitted'});}finally{provider.dispose();}
});
test('dispose remains terminal even after an abandoned operation eventually returns',async()=>{
 const f=fixture();try{const first=assert.rejects(f.provider.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});await flush();f.provider.dispose();await first;f.release();await flush();await assert.rejects(f.provider.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});assert.equal(f.calls(),1);}finally{await f.close();}
});
test('failure before dispatch releases its slot and does not invent an in-flight operation',async()=>{
 let schedules=0,calls=0;const p=createSupabaseAuthProvider({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_fixture',maxPending:1,timeoutMs:1000,now:()=>1000,schedule:()=>{if(++schedules===1)throw Error('PRIVATE');return()=>{};},fetch:(async()=>{calls++;return response();}) as typeof fetch});
 try{await assert.rejects(p.signUp(credentials,new AbortController().signal),{code:'auth_unavailable'});assert.equal(calls,0);assert.deepEqual(await p.signUp(credentials,new AbortController().signal),{status:'submitted'});assert.equal(calls,1);}finally{p.dispose();}
});
