import test from 'node:test';import assert from 'node:assert/strict';
import {createSessionRpcTransport} from '../src/session-rpc.ts';
import type {MembershipRpc} from '../src/membership-directory.ts';
const user='76000000-0000-4000-8000-000000000001',company='76000000-0000-4000-8000-000000000002';
const commands=[{name:'request_staff',params:{p_company:company}},{name:'approve_staff',params:{p_company:company,p_user:user}},{name:'revoke_staff',params:{p_company:company,p_user:user}},{name:'accept_staff_invite',params:{p_invite:company,p_token:'synthetic_'.repeat(4)}}] as const;
type Command=Parameters<MembershipRpc>[0];
const deferred=<T>()=>{let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};};
function setup(response:()=>Response|Promise<Response>){
  let time=1000;const calls:string[]=[],timers=new Map<()=>void,number>();
  const channel=createSessionRpcTransport({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_fixture',now:()=>time,timeoutMs:200,schedule:(fn,ms)=>{timers.set(fn,ms);return()=>{timers.delete(fn);};},fetch:async(input)=>{
    const path=new URL(String(input)).pathname;calls.push(path);return path==='/auth/v1/user'?Response.json({id:user,role:'authenticated'}):response();
  }});
  const bind=async(token='fixture.initial')=>{const bound=await channel.bindSession({userId:user,sessionKey:'fixture-session',accessToken:token,expiresAt:5000});assert(bound.ok);return bound.value;};
  return{channel,bind,calls,timeout:()=>{for(const [fn,ms]of[...timers])if(ms===200)fn();},expire:()=>{time=5000;for(const [fn,ms]of[...timers])if(ms===4000)fn();}};
}
test('only SQL void membership endpoints acknowledge genuine empty204 without JSON fabrication',async()=>{
  for(const command of commands){const s=setup(()=>new Response(null,{status:204})),lease=await s.bind();assert.deepEqual(await lease.membership(command,new AbortController().signal),{data:null,error:null});assert.equal(s.calls.at(-1),'/rest/v1/rpc/'+command.name);s.channel.signOut();}
});
test('JSON-returning membership endpoints including link_patient reject204',async()=>{
  const json:Command[]=[{name:'link_patient',params:{p_company:company}},{name:'my_connect_memberships',params:{p_after_company:null,p_after_role:null}},{name:'search_connect_companies',params:{p_query:'synthetic',p_after:null}},{name:'managed_connect_staff',params:{p_company:company,p_after:null}}];
  for(const command of json){const s=setup(()=>new Response(null,{status:204})),lease=await s.bind();await assert.rejects(lease.membership(command,new AbortController().signal),/^Error: Session transport unavailable$/);s.channel.signOut();}
});
test('void204 requires zero or absent declared length; a stalled body is cancelled at deadline',async()=>{
  for(const length of ['1','-1','invalid']){const s=setup(()=>new Response(null,{status:204,headers:{'content-length':length}})),lease=await s.bind();await assert.rejects(lease.membership(commands[0],new AbortController().signal));s.channel.signOut();}
  let cancelled=0;const stalled=new ReadableStream<Uint8Array>({cancel(){cancelled++;}}),s=setup(()=>{const response=new Response(null,{status:204});Object.defineProperty(response,'body',{value:stalled});return response;}),lease=await s.bind();
  const pending=lease.membership(commands[0],new AbortController().signal);await new Promise(resolve=>setImmediate(resolve));assert(stalled.locked);s.timeout();
  await assert.rejects(pending);assert.equal(cancelled,1);s.channel.signOut();
  const zero=setup(()=>new Response(null,{status:204,headers:{'content-length':'0'}})),valid=await zero.bind();assert.deepEqual(await valid.membership(commands[0],new AbortController().signal),{data:null,error:null});zero.channel.signOut();
});
test('membership200 JSON behavior stays unchanged for void and UUID-returning endpoints',async()=>{
  const s=setup(()=>Response.json(null)),lease=await s.bind();assert.deepEqual(await lease.membership(commands[0],new AbortController().signal),{data:null,error:null});s.channel.signOut();
  const id=setup(()=>Response.json(company)),other=await id.bind();assert.deepEqual(await other.membership({name:'link_patient',params:{p_company:company}},new AbortController().signal),{data:company,error:null});id.channel.signOut();
});
test('late void acknowledgement cannot cross abort, logout, expiry or replacement lease',async()=>{
  for(const mode of ['abort','logout','expiry','replacement'] as const){
    const held=deferred<Response>(),entered=deferred<void>(),s=setup(()=>{entered.resolve();return held.promise;}),lease=await s.bind(),ac=new AbortController();
    const pending=lease.membership(commands[0],ac.signal);await entered.promise;
    if(mode==='abort')ac.abort();else if(mode==='logout')s.channel.signOut();else if(mode==='expiry')s.expire();else await s.bind('fixture.replacement');
    const failed=assert.rejects(pending);held.resolve(new Response(null,{status:204}));await failed;s.channel.signOut();
  }
});
