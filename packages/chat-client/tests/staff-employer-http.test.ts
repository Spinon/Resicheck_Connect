import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionRpcTransport} from '../src/session-rpc.ts';
import {createStaffEmployerReader} from '../src/staff-employer.ts';
const projectUrl='https://ibdlvlwdzmsrbqadrudb.supabase.co',publishableKey='sb_publishable_synthetic_only';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',co='00000000-0000-4000-8000-000000000003';
const input=(id=a,token='synthetic-token-a')=>({userId:id,sessionKey:'synthetic-'+id,accessToken:token,expiresAt:5000});
const own=()=>({state:'active',company_id:co,name:'Empresa fictícia',company_available:false});
type Call={url:string;init:RequestInit};
function setup(handler:(c:Call)=>Response|Promise<Response>){
 const calls:Call[]=[],timers=new Set<{fn:()=>void;ms:number}>();let time=1000;
 const schedule=(fn:()=>void,ms:number)=>{const j={fn,ms};timers.add(j);return()=>{timers.delete(j);};};
 const fetch:typeof globalThis.fetch=async(url,init)=>{const c={url:String(url),init:init!};calls.push(c);return handler(c);};
 const transport=createSessionRpcTransport({projectUrl,publishableKey,fetch,now:()=>time,schedule,timeoutMs:200,maxPending:2});
 return {transport,calls,schedule,time:(n:number)=>{time=n;},fire:(ms=200)=>{for(const t of [...timers])if(t.ms===ms)t.fn();}};
}
const auth=(id=a)=>Response.json({id,role:'authenticated'}),signal=()=>new AbortController().signal;
async function bind(s:ReturnType<typeof setup>,i=input()){const r=await s.transport.bindSession(i);assert(r.ok);return r.value;}
function deferred(){let resolve!:(r:Response)=>void;const promise=new Promise<Response>(r=>{resolve=r;});return{promise,resolve};}
const error={data:null,error:{code:'UNAVAILABLE'}};

test('own employer uses verified captured bearer, fixed POST endpoint and empty body',async()=>{
 const s=setup(c=>c.url.endsWith('/user')?auth():Response.json(own())),lease=await bind(s);
 assert.deepEqual(await lease.staffEmployer(signal()),{data:own(),error:null});
 const c=s.calls[1],h=new Headers(c.init.headers);
 assert.equal(c.url,projectUrl+'/rest/v1/rpc/my_connect_staff_employer');assert.equal(c.init.method,'POST');assert.equal(c.init.body,'{}');
 assert.equal(h.get('Authorization'),'Bearer synthetic-token-a');assert.equal(h.get('apikey'),publishableKey);
 assert.equal(h.get('Content-Profile'),'public');assert.equal(h.get('Accept-Profile'),'public');
 assert.equal(c.init.redirect,'error');assert.equal(c.init.credentials,'omit');assert.equal(c.init.cache,'no-store');
 assert(!JSON.stringify(lease).includes('synthetic-token-a'));lease.close();
});
test('HTTP DTO passes through strict reader and malformed or extra fields never become a hint',async()=>{
 for(const value of [own(),{state:'none'},{...own(),private_reason:'SYNTHETIC_PRIVATE'},{...own(),company_available:'false'}]){
  const s=setup(c=>c.url.endsWith('/user')?auth():Response.json(value)),l=await bind(s);
  const r=createStaffEmployerReader({rpc:l.staffEmployer,current:()=>true,schedule:s.schedule,timeoutMs:300});
  const got=await r.read();assert.equal(got.ok,!('private_reason'in value)&&!('company_available'in value&&value.company_available==='false'));r.close();l.close();
 }
});
test('HTTP checks physical response budget without content-length and with lying header',async()=>{
 for(const headers of [{} as Record<string,string>,{'content-length':'2'},{'content-length':'4097'}]){
  const s=setup(c=>c.url.endsWith('/user')?auth():new Response(' '.repeat(4097),{headers:{'content-type':'application/json',...headers}})),l=await bind(s);
  assert.deepEqual(await l.staffEmployer(signal()),error);l.close();
 }
});
test('malformed JSON UTF8 MIME redirect and origin fail with generic errors',async()=>{
 const redirected=Response.json(own());Object.defineProperty(redirected,'redirected',{value:true});
 const foreign=Response.json(own());Object.defineProperty(foreign,'url',{value:'https://other.invalid/'});
 for(const response of [redirected,foreign,new Response('PRIVATE'),new Response('{bad',{headers:{'content-type':'application/json'}}),new Response(new Uint8Array([255]),{headers:{'content-type':'application/json'}})]){
  const s=setup(c=>c.url.endsWith('/user')?auth():response),l=await bind(s);assert.deepEqual(await l.staffEmployer(signal()),error);l.close();
 }
});
test('Auth denial closes entire lease, rate limits and SQL errors omit server diagnostics',async()=>{
 for(const status of [400,401,403,429,500]){
  const s=setup(c=>c.url.endsWith('/user')?auth():Response.json({code:'PRIVATE',details:'SYNTHETIC_PRIVATE'},{status})),l=await bind(s);
  assert.deepEqual(await l.staffEmployer(signal()),{data:null,error:{code:[401,403].includes(status)?'42501':status===429?'RATE_LIMITED':'UNAVAILABLE'}});
  if([401,403].includes(status)){const n=s.calls.length;await l.staffEmployer(signal());assert.equal(s.calls.length,n);}
  l.close();
 }
});
test('logout discards late metadata and an old lease never uses replacement account token',async()=>{
 const d=deferred();let who=a;const s=setup(c=>c.url.endsWith('/user')?auth(who):d.promise),old=await bind(s),p=old.staffEmployer(signal());
 who=b;const next=await bind(s,input(b,'synthetic-token-b'));assert.deepEqual(await p,error);d.resolve(Response.json(own()));
 const n=s.calls.length;assert.deepEqual(await old.staffEmployer(signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,n);
 next.close();
});
test('same-account token renewal invalidates previous request and dispatches only new bearer',async()=>{
 const d=deferred();let blocked=true;const s=setup(c=>c.url.endsWith('/user')?auth():blocked?d.promise:Response.json({state:'none'}));
 const old=await bind(s),p=old.staffEmployer(signal());blocked=false;const next=await bind(s,input(a,'synthetic-renewed-token'));
 assert.deepEqual(await p,error);assert.deepEqual(await next.staffEmployer(signal()),{data:{state:'none'},error:null});
 assert.equal(new Headers(s.calls.at(-1)!.init.headers).get('Authorization'),'Bearer synthetic-renewed-token');d.resolve(Response.json(own()));next.close();
});
test('caller cancellation, deadline and expiry prevent accepting stale metadata',async()=>{
 for(const mode of ['abort','deadline','expiry']){
  const d=deferred(),s=setup(c=>c.url.endsWith('/user')?auth():d.promise),l=await bind(s),ac=new AbortController(),p=l.staffEmployer(ac.signal);
  if(mode==='abort')ac.abort();else if(mode==='deadline')s.fire();else{s.time(5000);s.fire(4000);}
  assert.deepEqual(await p,error);assert(s.calls[1].init.signal!.aborted);d.resolve(Response.json(own()));l.close();
 }
});
test('pre-aborted request and expired lease do not dispatch and all ports share capacity',async()=>{
 const d=deferred(),s=setup(c=>c.url.endsWith('/user')?auth():d.promise),l=await bind(s),ac=new AbortController();ac.abort();
 assert.deepEqual(await l.staffEmployer(ac.signal),error);assert.equal(s.calls.length,1);
 const p=l.staffEmployer(signal()),q=l.staffEmployer(signal());assert.deepEqual(await l.staffEmployer(signal()),error);assert.equal(s.calls.length,3);
 l.close();await Promise.all([p,q]);d.resolve(Response.json(own()));
 const t=setup(c=>c.url.endsWith('/user')?auth():Response.json(own())),n=await bind(t);t.time(5000);
 assert.deepEqual(await n.staffEmployer(signal()),{data:null,error:{code:'42501'}});assert.equal(t.calls.length,1);
});
