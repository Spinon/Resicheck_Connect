import test from 'node:test';import assert from 'node:assert/strict';
import {createTextSessionChannel} from '../src/text-session-channel.ts';
import {createRecentHistoryRead} from '../src/recent-history-read.ts';
import {createHistoryWindow} from '../src/history-window.ts';
const id=(n:number)=>'70000000-0000-4000-8000-'+String(n).padStart(12,'0'),user=id(1),company=id(2),conversation=id(3),foreign=id(4);
const wire=(n:number,patch:Record<string,unknown>={})=>({id:id(100+n),company_id:company,conversation_id:conversation,sender_id:user,sender_role:'patient',sequence:n,accepted_at:'2026-11-08T12:00:00.123456+00:00',kind:'text',body:'Mensagem sintética 👩🏽‍⚕️',important:false,...patch});
const request={companyId:company,conversationId:conversation,before:null,limit:25} as const;
const deferred=<T>()=>{let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};};
type Call={url:URL;init:RequestInit};
function setup(handler?:(call:Call)=>Response|Promise<Response>){
  let time=1000;const calls:Call[]=[],timers=new Set<{fn:()=>void;ms:number}>();
  const schedule=(fn:()=>void,ms:number)=>{const entry={fn,ms};timers.add(entry);return()=>{timers.delete(entry);};};
  const fetch:typeof globalThis.fetch=async(input,init)=>{
    const call={url:new URL(String(input)),init:init!};calls.push(call);
    if(call.url.pathname==='/auth/v1/user')return Response.json({id:user,role:'authenticated'});
    if(handler)return handler(call);
    return call.url.pathname==='/rest/v1/conversations'?Response.json([{id:conversation,company_id:company,patient_id:user}]):Response.json([wire(1)]);
  };
  const channel=createTextSessionChannel({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_synthetic',fetch,now:()=>time,schedule,timeoutMs:200,maxPending:2});
  return{channel,calls,schedule,setTime:(value:number)=>{time=value;},fire:(ms:number)=>{for(const entry of [...timers])if(entry.ms===ms)entry.fn();}};
}
async function open(s:ReturnType<typeof setup>,token='synthetic-only-A'){
  const session=await s.channel.bindSession({userId:user,sessionKey:'synthetic-session',accessToken:token,expiresAt:5000});assert(session.ok);
  const context=session.value.openConversation(company,conversation)!;assert(context.readRecent);return{session:session.value,context,read:context.readRecent};
}
const guard=()=>Response.json([{id:conversation,company_id:company,patient_id:user}]);
const generic=/^Error: Text channel unavailable$/;

test('recent capability uses fixed projected descending GET26 and validates lookahead before exposing25',async()=>{
  const rows=Array.from({length:26},(_,i)=>wire(100-i));const s=setup(c=>c.url.pathname.endsWith('/conversations')?guard():Response.json(rows));
  const {read}=await open(s);const page=await read(request);assert.equal(page.items.length,25);assert.equal(page.hasOlder,true);assert.equal(page.items[0].sequence,100);assert.equal(page.items.at(-1)!.sequence,76);
  assert(Object.isFrozen(page)&&Object.isFrozen(page.items)&&Object.isFrozen(page.items[0]));
  assert.deepEqual(s.calls.map(c=>c.url.pathname),['/auth/v1/user','/rest/v1/conversations','/rest/v1/messages','/rest/v1/conversations']);
  const call=s.calls[2];assert.equal(call.init.method,'GET');assert.equal(call.init.body,undefined);
  assert.deepEqual([...call.url.searchParams.keys()].sort(),['company_id','conversation_id','limit','order','select']);
  assert.equal(call.url.searchParams.get('order'),'sequence.desc');assert.equal(call.url.searchParams.get('limit'),'26');
  assert.equal(call.url.searchParams.get('select'),'id,company_id,conversation_id,sender_id,sender_role,sequence,accepted_at,kind,body,important');
  assert.equal(new Headers(call.init.headers).get('Authorization'),'Bearer synthetic-only-A');assert.equal(new Headers(call.init.headers).get('Accept-Profile'),'public');
  assert.equal(call.init.redirect,'error');assert.equal(call.init.credentials,'omit');assert(!JSON.stringify(page).includes('synthetic-only-A'));s.channel.signOut();
});
test('exclusive before boundary supports1/empty and safeint string sequences without widening query',async()=>{
  const s=setup(c=>c.url.pathname.endsWith('/conversations')?guard():Response.json(c.url.searchParams.get('sequence')==='lt.1'?[]:[wire(1,{sequence:String(Number.MAX_SAFE_INTEGER-1)})]));
  const {read}=await open(s);assert.deepEqual(await read({...request,before:1}),{items:[],hasOlder:false});
  const page=await read({...request,before:Number.MAX_SAFE_INTEGER});assert.equal(page.items[0].sequence,Number.MAX_SAFE_INTEGER-1);
  assert.equal(s.calls.filter(c=>c.url.pathname.endsWith('/messages')).at(-1)!.url.searchParams.get('sequence'),'lt.9007199254740991');s.channel.signOut();
});
test('invalid cursors/routing/extra fields reject before GET and request getters are captured once before async work',async()=>{
  const s=setup(),{read}=await open(s);
  for(const patch of [{before:0},{before:-1},{before:1.5},{before:Number.MAX_SAFE_INTEGER+1},{before:'1'},{limit:26},{companyId:foreign},{conversationId:foreign},{url:'https://private.invalid'},{select:'*'}])await assert.rejects(read({...request,...patch} as never),generic);
  assert.equal(s.calls.length,1);let beforeReads=0,companyReads=0;
  await read({...request,get companyId(){companyReads++;return company;},get before(){beforeReads++;return null;}});
  assert.equal(beforeReads,1);assert.equal(companyReads,1);s.channel.signOut();
  const entered=deferred<void>(),release=deferred<Response>();let probes=0;
  const held=setup(c=>{if(c.url.pathname.endsWith('/conversations')){if(++probes===1){entered.resolve();return release.promise;}return guard();}return Response.json([wire(10)]);});
  const cap=await open(held),mutable={...request,before:20};const pending=cap.read(mutable);await entered.promise;mutable.before=1;release.resolve(guard());await pending;
  assert.equal(held.calls[2].url.searchParams.get('sequence'),'lt.20');held.channel.signOut();
});
test('malformed26th lookahead, duplicates, non-descending pages and scope mismatches reject the whole page',async()=>{
  const base=Array.from({length:26},(_,i)=>wire(100-i));
  for(const patch of [{company_id:foreign},{conversation_id:foreign},{id:base[0].id},{sequence:101},{sequence:0},{sequence:'9007199254740992'},{sender_role:'manager'},{body:'\ud800'},{important:'true'},{accepted_at:'2026-02-30T12:00:00Z'},{private_field:'not projected'}]){
    const rows=base.map((row,i)=>i===25?{...row,...patch}:row),s=setup(c=>c.url.pathname.endsWith('/conversations')?guard():Response.json(rows)),{read}=await open(s);
    await assert.rejects(read(request),generic);s.channel.signOut();
  }
  for(const rows of [[wire(10),wire(11)],Array.from({length:27},(_,i)=>wire(100-i)),[wire(20)]]){
    const s=setup(c=>c.url.pathname.endsWith('/conversations')?guard():Response.json(rows)),{read}=await open(s);
    await assert.rejects(read({...request,before:20}),generic);s.channel.signOut();
  }
});
test('revoked/mismatched post-read conversation guard closes capability and never returns rows',async()=>{
  for(const changed of [[],[{id:conversation,company_id:company,patient_id:foreign}]]){
    let probes=0;const s=setup(c=>c.url.pathname.endsWith('/conversations')?++probes===1?guard():Response.json(changed):Response.json([wire(1)]));
    const {read,context}=await open(s);let closed=0;context.onClose(()=>{closed++;});await assert.rejects(read(request),generic);
    assert.equal(context.active(),false);assert.equal(closed,1);s.channel.signOut();
  }
});
test('logout, lease replacement and context switch fence in-flight and late read pages',async()=>{
  for(const mode of ['logout','replace','context'] as const){
    const entered=deferred<void>(),release=deferred<Response>(),s=setup(c=>{if(c.url.pathname.endsWith('/conversations'))return guard();entered.resolve();return release.promise;});
    const {read,session}=await open(s),pending=read(request);await entered.promise;
    if(mode==='logout')s.channel.signOut();else if(mode==='replace')await open(s,'synthetic-only-B');else session.openConversation(foreign,id(5));
    await assert.rejects(pending,generic);release.resolve(Response.json([wire(1)]));await new Promise(r=>setImmediate(r));
    assert.equal(s.calls.filter(c=>c.url.pathname.endsWith('/conversations')).length,1);s.channel.signOut();
  }
});
test('abort, expiry and timeout stop recent reads without later post-probe',async()=>{
  for(const mode of ['abort','expiry','timeout'] as const){
    const entered=deferred<void>(),release=deferred<Response>(),s=setup(c=>{if(c.url.pathname.endsWith('/conversations'))return guard();entered.resolve();return release.promise;});
    const {read}=await open(s),ac=new AbortController(),pending=read(request,ac.signal);await entered.promise;
    if(mode==='abort')ac.abort();else if(mode==='expiry'){s.setTime(5000);s.fire(4000);}else s.fire(200);
    await assert.rejects(pending,generic);release.resolve(Response.json([wire(1)]));await new Promise(r=>setImmediate(r));assert.equal(s.calls.length,3);s.channel.signOut();
  }
});
test('recent read inherits MIME/actual byte budget from existing GET rather than adding a request path',async()=>{
  for(const response of [()=>new Response('private error',{headers:{'content-type':'text/plain'}}),()=>Response.json([],{headers:{'content-length':'2097153'}})]){
    const s=setup(c=>c.url.pathname.endsWith('/conversations')?guard():response()),{read}=await open(s);await assert.rejects(read(request),generic);s.channel.signOut();
  }
});
test('lookahead getters are read once, cloned, and a final owner invalidation withholds decoded data',async()=>{
  let reads=0,live=true;const row=wire(2);Object.defineProperty(row,'sequence',{enumerable:true,get(){reads++;return 2;}});
  const read=createRecentHistoryRead({companyId:company,conversationId:conversation,current:()=>live,guard:async()=>user,get:async()=>[row],close:()=>{live=false;}});
  const page=await read(request);assert.equal(reads,1);row.body='changed';assert.equal(page.items[0].body,'Mensagem sintética 👩🏽‍⚕️');
  const late=wire(1);Object.defineProperty(late,'important',{enumerable:true,get(){live=false;return false;}});
  const fenced=createRecentHistoryRead({companyId:company,conversationId:conversation,current:()=>live,guard:async()=>user,get:async()=>[late],close:()=>{live=false;}});
  await assert.rejects(fenced(request),generic);
});
test('real window composition consumes latest/older/refresh with only injected in-memory fetch',async()=>{
  let rows=Array.from({length:137},(_,i)=>wire(137-i));
  const s=setup(c=>{if(c.url.pathname.endsWith('/conversations'))return guard();const before=c.url.searchParams.get('sequence');const ceiling=before?Number(before.slice(3)):Infinity;return Response.json(rows.filter(row=>row.sequence<ceiling).slice(0,26));});
  const {read,context}=await open(s),window=createHistoryWindow({context:{userId:user,sessionKey:'synthetic-session',companyId:company,conversationId:conversation},readPort:read,current:context.active,schedule:s.schedule,timeoutMs:200,maxMessages:100});
  assert.equal(await window.loadLatest(),true);assert.deepEqual(window.snapshot().messages.map(row=>row.sequence),Array.from({length:25},(_,i)=>113+i));
  for(let i=0;i<4;i++)assert.equal(await window.loadOlder(),true);
  assert.equal(window.snapshot().messages.length,100);assert.equal(window.snapshot().olderWindow,true);
  rows=[wire(138),...rows];assert.equal(await window.refreshLatest(),true);assert.equal(window.snapshot().messages.at(-1)!.sequence,138);assert.equal(window.snapshot().messages.length,25);
  s.channel.signOut();assert.equal(window.snapshot().status,'unavailable');assert.equal(window.snapshot().messages.length,0);window.close();
});
