import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionRpcTransport} from '../src/session-rpc.ts';

const user='77000000-0000-4000-8000-000000000001',company='77000000-0000-4000-8000-000000000002';
const commands=[{name:'request_staff',params:{p_company:company}},{name:'approve_staff',params:{p_company:company,p_user:user}},{name:'revoke_staff',params:{p_company:company,p_user:user}}] as const;
const deferred=<T>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};};
function response(body:ReadableStream<Uint8Array>|null,length?:string){
 const r=new Response(null,{status:204,headers:length===undefined?{}:{'content-length':length}});
 // Node forbids constructing a 204 with a body. Model Expo's cached getter
 // without importing native modules or claiming to execute Expo/Android.
 Object.defineProperty(r,'body',{get:()=>body});return r;
}
function setup(reply:()=>Response){
 let time=1000;const timers=new Map<()=>void,number>(),calls:{path:string;init:RequestInit}[]=[];
 const channel=createSessionRpcTransport({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_native_void_fixture',now:()=>time,timeoutMs:200,
  schedule:(fn,ms)=>{timers.set(fn,ms);return()=>{timers.delete(fn);};},fetch:async(input,init)=>{const path=new URL(String(input)).pathname;calls.push({path,init:init!});return path==='/auth/v1/user'?Response.json({id:user,role:'authenticated'}):reply();}});
 const bind=async(token='synthetic-token-A')=>{const r=await channel.bindSession({userId:user,sessionKey:'synthetic-lease',accessToken:token,expiresAt:5000});assert(r.ok);return r.value;};
 return{channel,bind,calls,fire:(ms:number)=>{for(const [fn,delay]of[...timers])if(delay===ms)fn();},expire(){time=5000;for(const [fn,delay]of[...timers])if(delay===4000)fn();}};
}
async function until(check:()=>boolean){for(let n=0;n<30;n++){if(check())return;await new Promise(r=>setImmediate(r));}throw Error('Synthetic native-body model did not settle');}
function empty(count=0){let emitted=0;return new ReadableStream<Uint8Array>({pull(c){if(emitted++<count)c.enqueue(new Uint8Array(0));else c.close();}},{highWaterMark:0});}

test('Expo-shaped zero-byte EOF acknowledges the three management void RPCs without JSON fabrication',async()=>{
 for(const command of commands)for(const length of [undefined,'0']){
  const body=empty(),s=setup(()=>response(body,length)),lease=await s.bind();try{
   assert.deepEqual(await lease.membership(command,new AbortController().signal),{data:null,error:null});assert.equal(body.locked,false);
   const call=s.calls.at(-1)!;assert.equal(call.path,'/rest/v1/rpc/'+command.name);assert.equal(s.calls.length,2);assert.deepEqual(JSON.parse(String(call.init.body)),command.params);
   assert.equal(new Headers(call.init.headers).get('Authorization'),'Bearer synthetic-token-A');assert.equal(call.init.cache,'no-store');assert.equal(call.init.credentials,'omit');assert.equal(call.init.redirect,'error');
  }finally{s.channel.signOut();}
 }
});

test('zero-byte chunks are bounded: sixteen then EOF succeed, seventeen and an endless producer are cancelled',async()=>{
 const accepted=setup(()=>response(empty(16))),lease=await accepted.bind();try{assert.deepEqual(await lease.membership(commands[0],new AbortController().signal),{data:null,error:null});}finally{accepted.channel.signOut();}
 for(const endless of [false,true]){
  let pulls=0,cancelled=0;const body=new ReadableStream<Uint8Array>({pull(c){pulls++;if(endless||pulls<=17)c.enqueue(new Uint8Array(0));else c.close();},cancel(){cancelled++;}},{highWaterMark:0});
  const s=setup(()=>response(body)),bound=await s.bind();try{await assert.rejects(bound.membership(commands[0],new AbortController().signal),{message:'Session transport unavailable'});assert.equal(pulls,17);assert.equal(cancelled,1);assert.equal(body.locked,false);assert.equal(s.calls.length,2);}finally{s.channel.signOut();}
 }
});

test('any nonzero byte rejects the native void ACK and cancels unread data',async()=>{
 for(const bytes of [new Uint8Array([0]),new Uint8Array([32]),new TextEncoder().encode('null')]){
  let cancelled=0;const body=new ReadableStream<Uint8Array>({pull(c){c.enqueue(bytes);},cancel(){cancelled++;}},{highWaterMark:0});const s=setup(()=>response(body)),lease=await s.bind();
  try{await assert.rejects(lease.membership(commands[0],new AbortController().signal));assert.equal(cancelled,1);assert.equal(body.locked,false);}finally{s.channel.signOut();}
 }
});

test('non-Uint8Array chunks and malformed EOF payloads reject even when their length is zero',async()=>{
 for(const value of ['',null,undefined,new Uint16Array(0),new ArrayBuffer(0)]){
  let cancelled=0;const body=new ReadableStream<unknown>({pull(c){c.enqueue(value);},cancel(){cancelled++;}},{highWaterMark:0}) as ReadableStream<Uint8Array>,s=setup(()=>response(body)),lease=await s.bind();
  try{await assert.rejects(lease.membership(commands[0],new AbortController().signal));assert.equal(cancelled,1);}finally{s.channel.signOut();}
 }
 const body={getReader:()=>({read:async()=>({done:true,value:new Uint8Array([1])}),cancel:async()=>{},releaseLock(){}})} as unknown as ReadableStream<Uint8Array>,s=setup(()=>response(body)),lease=await s.bind();
 try{await assert.rejects(lease.membership(commands[0],new AbortController().signal));}finally{s.channel.signOut();}
});

test('Content-Length must be absent or exactly zero even if a native body would end empty',async()=>{
 for(const length of ['1','-1','-0','00','+0','0.0','invalid','']){
  let cancelled=0,pulled=0;const body=new ReadableStream<Uint8Array>({pull(c){pulled++;c.close();},cancel(){cancelled++;}},{highWaterMark:0}),s=setup(()=>response(body,length)),lease=await s.bind();
  try{await assert.rejects(lease.membership(commands[0],new AbortController().signal));assert.equal(pulled,0);assert.equal(cancelled,1);}finally{s.channel.signOut();}
 }
});

test('stalled native body remains subject to the original request timeout and cancellation',async()=>{
 let cancelled=0;const body=new ReadableStream<Uint8Array>({cancel(){cancelled++;}}),s=setup(()=>response(body)),lease=await s.bind();
 try{const pending=lease.membership(commands[0],new AbortController().signal);await until(()=>body.locked);const failed=assert.rejects(pending,{message:'Session transport unavailable'});s.fire(200);await failed;assert.equal(cancelled,1);assert.equal(body.locked,false);assert(s.calls.at(-1)?.init.signal?.aborted);assert.equal(s.calls.length,2);}finally{s.channel.signOut();}
});

test('caller abort, logout, expiry and replacement lease reject an in-progress zero-byte native body',async()=>{
 for(const mode of ['abort','logout','expiry','replacement']){
  let cancelled=0;const body=new ReadableStream<Uint8Array>({cancel(){cancelled++;}}),s=setup(()=>response(body)),lease=await s.bind(),ac=new AbortController();
  try{const pending=lease.membership(commands[1],ac.signal);await until(()=>body.locked);const failed=assert.rejects(pending,{message:'Session transport unavailable'});
   if(mode==='abort')ac.abort();else if(mode==='logout')s.channel.signOut();else if(mode==='expiry')s.expire();else await s.bind('synthetic-token-B');
   await failed;assert.equal(cancelled,1);assert.equal(body.locked,false);assert.equal(s.calls.filter(c=>c.path.includes('/rpc/')).length,1);
  }finally{s.channel.signOut();}
 }
});

test('late EOF from a reader ignoring cancellation cannot acknowledge an old lease or retry with a replacement token',async()=>{
 const held=deferred<ReadableStreamReadResult<Uint8Array>>();let readStarted=false,cancelled=0,released=0;
 const body={getReader:()=>({read(){readStarted=true;return held.promise;},cancel:async()=>{cancelled++;},releaseLock(){released++;}})} as unknown as ReadableStream<Uint8Array>,s=setup(()=>response(body)),lease=await s.bind();
 try{const pending=lease.membership(commands[2],new AbortController().signal);await until(()=>readStarted);const failed=assert.rejects(pending,{message:'Session transport unavailable'});await s.bind('synthetic-token-B');await failed;held.resolve({done:true,value:undefined});await new Promise(r=>setImmediate(r));assert(cancelled>=1);assert.equal(released,1);assert.equal(s.calls.filter(c=>c.path.includes('/rpc/')).length,1);assert.equal(new Headers(s.calls.find(c=>c.path.includes('/rpc/'))?.init.headers).get('Authorization'),'Bearer synthetic-token-A');}finally{s.channel.signOut();}
});

test('native body stream errors stay sanitized and a zero-byte 204 cannot stand in for a UUID/JSON response',async()=>{
 const body=new ReadableStream<Uint8Array>({pull(c){c.error(Error('Private native diagnostic'));}},{highWaterMark:0}),s=setup(()=>response(body)),lease=await s.bind();
 try{await assert.rejects(lease.membership(commands[0],new AbortController().signal),{message:'Session transport unavailable'});assert.equal(body.locked,false);}finally{s.channel.signOut();}
 const json=setup(()=>response(empty())),other=await json.bind();try{await assert.rejects(other.membership({name:'link_patient',params:{p_company:company}},new AbortController().signal),{message:'Session transport unavailable'});}finally{json.channel.signOut();}
});
