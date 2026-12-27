import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthOnlyProbe} from '../src/auth-only-probe.ts';
const user='00000000-0000-4000-8000-000000000001',origin='https://ibdlvlwdzmsrbqadrudb.supabase.co';
const input={email:'synthetic@example.invalid',password:'  synthetic password  '};
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
function setup(){const calls:{url:string;init:RequestInit}[]=[],jobs=new Set<()=>void>();
  const port={fetch:async(url:string,_init:RequestInit):Promise<Response>=>url.endsWith('grant_type=password')?json({access_token:'synthetic.access.value',refresh_token:'synthetic-refresh',expires_in:30,token_type:'bearer',user:{id:user,role:'authenticated'}}):url.endsWith('/user')?json({id:user,role:'authenticated'}):new Response(null,{status:204})};
  const probe=createAuthOnlyProbe({publishableKey:'sb_publishable_synthetic',fetch:((u,init)=>{calls.push({url:String(u),init:init!});return port.fetch(String(u),init!);}) as typeof fetch,now:()=>1000,schedule:fn=>{jobs.add(fn);return()=>{jobs.delete(fn);};},timeoutMs:100});return{probe,port,calls,jobs,timeout:()=>{for(const fn of [...jobs])fn();}};}
const signal=()=>new AbortController().signal;
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
test('Auth-only validates login/getUser and logs out without signup/RPC, storage or secret output',async()=>{
  const s=setup(),r=await s.probe.run(input,signal());assert.equal(r.outcome,'verified');assert.equal(r.remoteRevocationConfirmed,true);assert(Object.isFrozen(r));
  assert.deepEqual(s.calls.map(c=>c.url),[origin+'/auth/v1/token?grant_type=password',origin+'/auth/v1/user',origin+'/auth/v1/logout?scope=local']);assert.deepEqual(JSON.parse(s.calls[0]!.init.body as string),input);
  for(const privateValue of [input.email,input.password,'synthetic.access',user])assert(!JSON.stringify(r).includes(privateValue));assert.equal(s.jobs.size,0);s.probe.dispose();
});
test('verified Auth with failed revocation is not claimed remotely logged out',async()=>{
  const s=setup(),old=s.port.fetch;s.port.fetch=(url,init)=>url.endsWith('scope=local')?Promise.resolve(json({code:'private',message:'secret'},500)):old(url,init);
  const r=await s.probe.run(input,signal());assert.equal(r.outcome,'verified');assert.equal(r.remoteRevocationConfirmed,false);assert.equal(r.localSessionClosed,true);assert.equal(s.jobs.size,0);
});
test('different getUser subject and diagnostics fail closed; no database/bootstrap request',async()=>{
  const s=setup(),old=s.port.fetch;s.port.fetch=(url,init)=>url.endsWith('/user')?Promise.resolve(json({id:'00000000-0000-4000-8000-000000000002',role:'authenticated',message:'private'})):old(url,init);
  const r=await s.probe.run(input,signal());assert.equal(r.outcome,'unavailable');assert(s.calls.every(c=>!c.url.includes('/rest/')&&!c.url.includes('/signup')));assert.equal(s.jobs.size,0);
});
test('caller cancellation settles ignored HTTP and a late old login cannot affect a fresh probe',async()=>{
  const s=setup(),old=s.port.fetch;let resolve!:(r:Response)=>void;s.port.fetch=()=>new Promise(r=>{resolve=r;});const c=new AbortController(),running=s.probe.run(input,c.signal);await flush();assert.equal((await s.probe.run(input,signal())).outcome,'busy');c.abort();assert.equal((await running).outcome,'cancelled');s.port.fetch=old;
  const fresh=await s.probe.run(input,signal());assert.equal(fresh.outcome,'verified');resolve(json({private:'late'}));await flush();assert.equal(s.jobs.size,0);
});
test('deadline and disposal close local scope without claiming server rollback',async()=>{
  const s=setup();s.port.fetch=()=>new Promise(()=>{});const first=s.probe.run(input,signal());await flush();s.timeout();assert.equal((await first).outcome,'unavailable');assert.equal(s.jobs.size,0);
  const second=s.probe.run(input,signal());await flush();s.probe.dispose();const r=await second;assert.equal(r.outcome,'cancelled');assert.equal(r.remoteRevocationConfirmed,false);assert.equal((await s.probe.run(input,signal())).outcome,'cancelled');
});
