import test from 'node:test';import assert from 'node:assert/strict';
import {createTextSessionChannel} from '../src/text-session-channel.ts';
const id=(n:number)=>'79000000-0000-4000-8000-'+String(n).padStart(12,'0'),a=id(1),b=id(2),company=id(3),conversation=id(4);
type Call={url:URL;init:RequestInit};
const deferred=<T>()=>{let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const command={name:'my_connect_memberships',params:{p_after_company:null,p_after_role:null}};
const signal=()=>new AbortController().signal;
function setup(handler?:(call:Call)=>Response|Promise<Response>|undefined){
 let time=1000;const calls:Call[]=[],timers=new Map<()=>void,number>();
 const channel=createTextSessionChannel({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_fixture',now:()=>time,timeoutMs:200,schedule:(fn,ms)=>{timers.set(fn,ms);return()=>{timers.delete(fn);};},fetch:async(input,init)=>{
  const call={url:new URL(String(input)),init:init!};calls.push(call);const custom=handler?.(call);if(custom!==undefined)return custom;
  const path=call.url.pathname;
  if(path==='/auth/v1/user')return Response.json({id:new Headers(call.init.headers).get('Authorization')==='Bearer fixture.B'?b:a,role:'authenticated'});
  if(path==='/rest/v1/conversations')return Response.json([{id:conversation,company_id:company,patient_id:a}]);
  if(path==='/rest/v1/messages')return Response.json([]);
  if(path.endsWith('my_connect_staff_employer'))return Response.json({state:'none'});
  if(path.endsWith('my_connect_memberships'))return Response.json({items:[],has_more:false,next_cursor:null});
  throw Error('Unexpected fixture request');
 }});
 const bind=(actor:'A'|'B'='A')=>channel.bindSession({userId:actor==='A'?a:b,sessionKey:'session-'+actor,accessToken:'fixture.'+actor,expiresAt:5000});
 return{channel,calls,bind,expire:()=>{time=5000;for(const[fn,ms]of[...timers])if(ms===4000)fn();}};
}
test('one verified bind supplies membership/employer and conversation reads with the same captured session',async()=>{
 const s=setup(),bound=await s.bind();assert(bound.ok);const lease=bound.value;
 assert.equal(s.calls.filter(call=>call.url.pathname==='/auth/v1/user').length,1);
 assert.equal((await lease.membership(command,signal())).error,null);assert.equal((await lease.staffEmployer(signal())).error,null);
 const c=lease.openConversation(company,conversation)!;assert(c.readRecent);assert.deepEqual(await c.readRecent({companyId:company,conversationId:conversation,before:null,limit:25}),{items:[],hasOlder:false});
 assert(s.calls.every(call=>new Headers(call.init.headers).get('Authorization')==='Bearer fixture.A'));
 assert.equal(lease.userId,a);assert.equal(lease.sessionKey,'session-A');
 assert(!JSON.stringify(lease).includes('fixture.A'));assert(!Object.hasOwn(lease,'rpc'));s.channel.signOut();
});
test('conversation close preserves directory lease; signout/expiry close both capabilities',async()=>{
 for(const ending of ['signout','expiry'] as const){const s=setup(),bound=await s.bind();assert(bound.ok);const lease=bound.value,c=lease.openConversation(company,conversation)!;c.close();assert.equal(c.active(),false);assert.equal((await lease.membership(command,signal())).error,null);
  const next=lease.openConversation(company,conversation)!;let closed=0;next.onClose(()=>{closed++;});if(ending==='expiry')s.expire();else s.channel.signOut();
  const count=s.calls.length;assert.equal(next.active(),false);assert.equal(closed,1);assert.notEqual((await lease.membership(command,signal())).error,null);assert.notEqual((await lease.staffEmployer(signal())).error,null);assert.equal(s.calls.length,count);s.channel.signOut();}
});
test('logical membership denial does not close a conversation, real Auth refusal does',async()=>{
 for(const endpoint of ['my_connect_memberships','my_connect_staff_employer']){
  let authRefused=false;const s=setup(call=>call.url.pathname.endsWith(endpoint)?Response.json({code:authRefused?'42501':'P0001'},{status:authRefused?403:400}):undefined),bound=await s.bind();assert(bound.ok);const lease=bound.value,c=lease.openConversation(company,conversation)!;
  const invoke=()=>endpoint==='my_connect_memberships'?lease.membership(command,signal()):lease.staffEmployer(signal());
  assert.notEqual((await invoke()).error,null);assert.equal(c.active(),true);authRefused=true;assert.notEqual((await invoke()).error,null);assert.equal(c.active(),false);assert.equal(lease.openConversation(company,conversation),null);s.channel.signOut();
 }
});
test('local cancellation including late403 cannot be interpreted as session-wide Auth denial',async()=>{
 const held=deferred<Response>(),entered=deferred<void>(),s=setup(call=>call.url.pathname.endsWith('my_connect_memberships')?(entered.resolve(),held.promise):undefined),bound=await s.bind();assert(bound.ok);const lease=bound.value,c=lease.openConversation(company,conversation)!,ac=new AbortController();
 const pending=lease.membership(command,ac.signal);await entered.promise;ac.abort();await assert.rejects(pending);assert.equal(c.active(),true);
 held.resolve(Response.json({code:'42501'},{status:403}));await flush();assert.equal(c.active(),true);
 const pre=new AbortController();pre.abort();const count=s.calls.length;await assert.rejects(Promise.resolve(lease.staffEmployer(pre.signal)));assert.equal(c.active(),true);assert.equal(s.calls.length,count);s.channel.signOut();
});
test('late old membership reply and old lease close cannot invalidate its replacement',async()=>{
 const held=deferred<Response>(),entered=deferred<void>();let first=true;
 const s=setup(call=>call.url.pathname.endsWith('my_connect_memberships')&&first?(first=false,entered.resolve(),held.promise):undefined),old=await s.bind();assert(old.ok);
 const pending=old.value.membership(command,signal());await entered.promise;const fresh=await s.bind('B');assert(fresh.ok);const c=fresh.value.openConversation(company,conversation)!;
 assert.notEqual((await pending).error,null);held.resolve(Response.json({code:'42501'},{status:403}));await flush();old.value.close();assert.equal(c.active(),true);assert.equal((await fresh.value.membership(command,signal())).error,null);assert.equal(fresh.value.userId,b);s.channel.signOut();
});
test('concurrent bind and signout fence the older verification without any second Auth stage',async()=>{
 for(const action of ['replace','signout'] as const){const held=deferred<Response>(),entered=deferred<void>();let first=true;
  const s=setup(call=>call.url.pathname==='/auth/v1/user'&&first?(first=false,entered.resolve(),held.promise):undefined),old=s.bind();await entered.promise;
  if(action==='replace'){const fresh=await s.bind('B');assert(fresh.ok);held.resolve(Response.json({id:a,role:'authenticated'}));assert.equal((await old).ok,false);assert.equal((await fresh.value.membership(command,signal())).error,null);assert.equal(s.calls.filter(call=>call.url.pathname==='/auth/v1/user').length,2);}
  else{s.channel.signOut();held.resolve(Response.json({id:a,role:'authenticated'}));assert.equal((await old).ok,false);}
  s.channel.signOut();
 }
});
