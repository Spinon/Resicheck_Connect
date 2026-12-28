import test from 'node:test';import assert from 'node:assert/strict';
import {createAccessRecentControllers} from '../src/access-recent-controllers.ts';
import {createTextSessionChannel} from '../../../packages/chat-client/src/text-session-channel.ts';
import {createBasicTextFetch} from '../src/basic-text-http.ts';
import {createConversationHeadNotice} from '../src/conversation-head-notice.ts';
import {createHistoryWindow} from '../../../packages/chat-client/src/history-window.ts';
const id=(n:number)=>'9b000000-0000-4000-8000-'+String(n).padStart(12,'0'),user=id(1),co=id(2),cv=id(3);
const origin='https://ibdlvlwdzmsrbqadrudb.supabase.co',key='sb_publishable_head_local';
const wire=(n:number,text='Synthetic message '+n)=>({id:id(1000+n),company_id:co,conversation_id:cv,sender_id:user,sender_role:'patient',sequence:n,accepted_at:'2026-11-10T00:00:00Z',kind:'text',body:text,important:false});
async function until(fn:()=>boolean){for(let n=0;n<200;n++){await new Promise(r=>setImmediate(r));if(fn())return;}throw Error('Head fixture did not settle');}
/** Actual assembly/channel/HTTP boundary/history/watch; in-memory fetch/Auth only. */
async function fixture(detect=true){
 let clock=1000,serial=500,latest=130,allowed=true,failHead=false,held=false,release:(()=>void)|null=null,revokes=0,writes=0;
 const calls:{path:string;select:string|null}[]=[],timers=new Set<{due:number;fn:()=>void}>();
 const schedule=(fn:()=>void,ms:number)=>{const t={due:clock+ms,fn};timers.add(t);return()=>{timers.delete(t);};};
 const native:typeof fetch=async(input,init)=>{
  const u=new URL(String(input)),name=u.pathname.split('/').at(-1);calls.push({path:u.pathname,select:u.searchParams.get('select')});
  if(name==='user')return Response.json({id:user,role:'authenticated'});
  if(name==='my_profile_registration')return Response.json({profile_id:user,display_name:'Synthetic user',registration_state:'approved',identity_state:'unconfirmed'});
  if(name==='my_profile_registration_request')return Response.json({request_id:id(4),registration_state:'approved'});
  if(name==='my_company_registration_page')return Response.json({request_ids:[],has_more:false,next_cursor:null});
  if(name==='my_connect_memberships')return Response.json({items:allowed?[{company_id:co,name:'Synthetic company',address:'Synthetic',phone:'00',role:'patient',state:'active',conversation_id:cv}]:[],has_more:false,next_cursor:null});
  if(name==='my_connect_staff_employer')return Response.json({state:'none'});
  if(name==='conversations')return Response.json(allowed?[{id:cv,company_id:co,patient_id:user}]:[]);
  if(name==='messages'){
   if(u.searchParams.get('select')==='id,sequence'){
    if(failHead)throw Error('Synthetic private error');const head=latest?[{id:id(1000+latest),sequence:latest}]:[];
    if(held){held=false;await new Promise<void>(r=>{release=r;});}return Response.json(head);
   }
   const before=u.searchParams.get('sequence'),top=Math.min(latest,before?Number(before.slice(3))-1:latest);return Response.json(Array.from({length:Math.min(26,top)},(_,i)=>wire(top-i)));
  }
  if(name==='send_text'){writes++;const body=JSON.parse(String(init?.body));return Response.json(wire(++latest,body.p_body));}
  throw Error('Unexpected synthetic route '+name);
 };
 const transport=createTextSessionChannel({projectUrl:origin,publishableKey:key,fetch:createBasicTextFetch(native,key),now:()=>clock,schedule,timeoutMs:1000});
 const provider={signIn:async()=>({userId:user,accessToken:'fixture.only',refreshToken:'fixture.refresh',expiresAt:100000}),refresh:async()=>{throw Error('Unused');},signUp:async()=>({status:'submitted' as const}),revoke:async()=>{revokes++;return{remoteConfirmed:false};}};
 const app=createAccessRecentControllers({provider,transport,createId:()=>id(++serial),now:()=>clock,schedule,timeoutMs:1000,conversationAccess:{intervalMs:100,timeoutMs:50,detectNewMessages:detect}});
 assert(await app.auth.signIn('synthetic@example.invalid','fixture'));await until(()=>app.members.snapshot().stage==='ready'&&!app.members.snapshot().busy);assert(app.members.selectPatient(co));await until(()=>app.recent.snapshot().route==='chat'&&!app.recent.snapshot().host!.history.snapshot().busy);
 return{app,calls,timers,setLatest:(n:number)=>{latest=n;},deny:()=>{allowed=false;},fail:()=>{failHead=true;},hold:()=>{held=true;},isHeld:()=>release!==null,release:()=>{release?.();release=null;},advance:(ms=100,fire=true)=>{clock+=ms;if(fire)for(const t of [...timers])if(t.due<=clock){timers.delete(t);t.fn();}},revokes:()=>revokes,writes:()=>writes,close:async()=>{release?.();await app.dispose();assert.equal(timers.size,0);}};
}
test('ON combines exactly three GETs; OFF keeps one guard with no second watch or message read',async()=>{
 for(const enabled of [false,true]){const f=await fixture(enabled);try{const host=f.app.recent.snapshot().host!,old=host.history.snapshot(),start=f.calls.length;f.advance();await until(()=>f.calls.length>=start+(enabled?3:1));await new Promise(r=>setImmediate(r));assert.deepEqual(f.calls.slice(start).map(x=>x.path),enabled?['/rest/v1/conversations','/rest/v1/messages','/rest/v1/conversations']:['/rest/v1/conversations']);if(enabled)assert.equal(f.calls[start+1].select,'id,sequence');assert.equal(host.history.snapshot(),old);assert.equal(f.app.recent.snapshot().hasNewMessages,false);}finally{await f.close();}}
});
test('larger head exposes only advisory boolean and leaves draft/history/host unchanged until manual latest refresh',async()=>{
 const f=await fixture();try{const host=f.app.recent.snapshot().host!,history=host.history.snapshot();host.setDraft('Synthetic unsent draft');f.setLatest(131);f.advance();await until(()=>f.app.recent.snapshot().hasNewMessages);assert.equal(f.app.recent.snapshot().host,host);assert.equal(host.history.snapshot(),history);assert.equal(host.snapshot().draft,'Synthetic unsent draft');assert.equal(f.writes(),0);assert(await host.refreshLatest());assert.equal(f.app.recent.snapshot().hasNewMessages,false);assert.equal(host.history.snapshot().messages.at(-1)!.sequence,131);assert.equal(host.snapshot().draft,'Synthetic unsent draft');}finally{await f.close();}
});
test('older trimmed window compares the last latest watermark, never its pruned visible tail',async()=>{
 const f=await fixture();try{const host=f.app.recent.snapshot().host!;for(let n=0;n<4;n++)assert(await host.loadOlder());const old=host.history.snapshot();assert(old.olderWindow&&old.prunedNewer>0);assert(old.messages.at(-1)!.sequence<130);f.advance();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(f.app.recent.snapshot().hasNewMessages,false);f.setLatest(131);f.advance();await until(()=>f.app.recent.snapshot().hasNewMessages);assert.equal(host.history.snapshot(),old);assert(await host.refreshLatest());assert.equal(f.app.recent.snapshot().hasNewMessages,false);}finally{await f.close();}
});
test('explicit send preserves normal guards and clears advisory only through the successful post-ACK latest window',async()=>{
 const f=await fixture();try{const host=f.app.recent.snapshot().host!;f.setLatest(131);f.advance();await until(()=>f.app.recent.snapshot().hasNewMessages);const before=f.calls.length;host.setDraft('Synthetic outgoing');assert(await host.send());assert.equal(f.writes(),1);assert.equal(f.app.recent.snapshot().hasNewMessages,false);assert.equal(host.history.snapshot().messages.at(-1)!.sequence,132);assert.deepEqual(f.calls.slice(before).map(x=>x.path),['/rest/v1/conversations','/rest/v1/rpc/send_text','/rest/v1/conversations','/rest/v1/conversations','/rest/v1/messages','/rest/v1/conversations']);}finally{await f.close();}
});
test('late head resolved after absolute deadline never briefly publishes advisory and retires APP245 caches',async()=>{
 const f=await fixture();try{const host=f.app.recent.snapshot().host!,observed:boolean[]=[];f.app.recent.subscribe(()=>observed.push(f.app.recent.snapshot().hasNewMessages));host.setDraft('Synthetic draft');f.setLatest(131);f.hold();f.advance();await until(f.isHeld);f.advance(50,false);f.release();await until(()=>f.app.recent.snapshot().route==='unavailable');assert(!observed.includes(true));assert.equal(host.history.snapshot().messages.length,0);assert.equal(host.snapshot().draft,'');assert.equal(f.app.members.snapshot().context,null);assert.deepEqual(f.app.members.snapshot().inbox,[]);assert.equal(f.revokes(),0);const start=f.calls.length;f.advance(1000);await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,start);}finally{await f.close();}
});
test('denial or unknown head closes without retry while Auth stays live; all nonchat routes hide advisory',async()=>{
 for(const unknown of [false,true]){const f=await fixture();try{const host=f.app.recent.snapshot().host!;f.setLatest(131);f.advance();await until(()=>f.app.recent.snapshot().hasNewMessages);unknown?f.fail():f.deny();f.advance();await until(()=>f.app.recent.snapshot().route==='unavailable'&&!f.app.members.snapshot().busy);assert.equal(f.app.recent.snapshot().hasNewMessages,false);assert.equal(host.history.snapshot().messages.length,0);assert.equal(f.revokes(),0);assert.equal(f.app.auth.snapshot().status,'authenticated');await f.app.recent.back();assert.equal(f.app.recent.snapshot().hasNewMessages,false);}finally{await f.close();}}
});
test('background and reentry isolate a held head; stale response cannot signal a replacement owner',async()=>{
 const f=await fixture();try{const old=f.app.recent.snapshot().host!;f.setLatest(131);f.hold();f.advance();await until(f.isHeld);f.app.suspend();assert.equal(f.app.recent.snapshot().hasNewMessages,false);assert.equal(old.history.snapshot().messages.length,0);const start=f.calls.length;f.advance(1000);await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,start);f.release();f.app.resume();await until(()=>f.app.members.snapshot().stage==='ready'&&!f.app.members.snapshot().busy);assert(f.app.members.selectPatient(co));await until(()=>f.app.recent.snapshot().route==='chat');assert.notEqual(f.app.recent.snapshot().host,old);assert.equal(f.app.recent.snapshot().hasNewMessages,false);}finally{await f.close();}
});
test('initial watermark is unknown until a real latest page succeeds; authorized empty latest has baseline zero',async()=>{
 let release!:(r:unknown)=>void,current=true;const timers=new Set<()=>void>();const history=createHistoryWindow({context:{userId:user,sessionKey:'fixture',companyId:co,conversationId:cv},current:()=>current,schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:1000,readPort:()=>new Promise(r=>{release=r;})});const notice=createConversationHeadNotice({history,current:()=>current,changed:()=>{}});try{
 assert(notice.accept({id:id(10),sequence:1}));assert.equal(notice.snapshot(),false);const loading=history.loadLatest();await until(()=>!!release);assert.equal(notice.snapshot(),false);release({items:[],hasOlder:false});assert(await loading);assert.equal(notice.snapshot(),true);current=false;assert.equal(notice.snapshot(),false);assert.equal(notice.accept({id:id(11),sequence:2}),false);
 }finally{notice.dispose();history.close();assert.equal(timers.size,0);}
});
