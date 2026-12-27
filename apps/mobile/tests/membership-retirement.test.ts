import test from 'node:test';import assert from 'node:assert/strict';
import {createAccessRecentControllers} from '../src/access-recent-controllers.ts';
import {createTextSessionChannel} from '../../../packages/chat-client/src/text-session-channel.ts';
import {createConnectedNavigation,leaveConnectedConversation} from '../src/connected-navigation.ts';
import {createPrivacyAccessRecentRuntimeCore} from '../src/privacy-access-recent-core.ts';
const id=(n:number)=>'8f000000-0000-4000-8000-'+String(n).padStart(12,'0'),user=id(1),company=id(2),conversation=id(3),request=id(4),otherCompany=id(6);
async function settled(fn:()=>boolean){for(let n=0;n<150;n++){await new Promise(r=>setImmediate(r));if(fn())return;}throw Error('Local retirement fixture did not settle');}
/** Real controllers, channel, decoders and bounded HTTP routes; fetch/Auth/native
 * are synthetic ports. No server RLS, real Auth, Android or remote execution. */
function setup(){
 let clock=Date.now(),serial=200,allowed=true,readFails=false,holdMembership=false,released:(()=>void)|null=null,revokes=0,heldRpc:string|null=null,releaseRpc:(()=>void)|null=null,committedWrites=0;
 const timers=new Set<{due:number;fn:()=>void}>(),calls:string[]=[],aborts:AbortSignal[]=[],observedWrites:string[]=[];
 const schedule=(fn:()=>void,ms:number)=>{const t={due:clock+ms,fn};timers.add(t);return()=>{timers.delete(t);};};
 const memberships=()=>({items:allowed?[{company_id:company,name:'Synthetic company A',address:'Synthetic',phone:'00',role:'staff',state:'active',conversation_id:null},{company_id:otherCompany,name:'Synthetic company B',address:'Synthetic',phone:'00',role:'patient',state:'active',conversation_id:id(7)}]:[{company_id:otherCompany,name:'Synthetic company B',address:'Synthetic',phone:'00',role:'patient',state:'active',conversation_id:id(7)}],has_more:false,next_cursor:null});
 const inbox=()=>({items:Array.from({length:4},(_,i)=>({company_id:company,conversation_id:i===0?conversation:id(30+i),patient_id:id(40+i),display_name:'PRIVATE_CLIENT_LABEL_'+i})),has_more:false,next_cursor:null});
 const transport=createTextSessionChannel({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_local_fixture',now:()=>clock,schedule,timeoutMs:1000,fetch:async(input,init)=>{
  const url=new URL(String(input)),name=url.pathname.split('/').at(-1);calls.push(url.pathname);
  if(url.pathname==='/auth/v1/user')return Response.json({id:user,role:'authenticated'});
  if(url.pathname==='/rest/v1/conversations'){const other=url.searchParams.get('company_id')==='eq.'+otherCompany;return Response.json(allowed||other?[{id:other?id(7):conversation,company_id:other?otherCompany:company,patient_id:other?user:id(40)}]:[]);}
  if(url.pathname==='/rest/v1/messages'){const other=url.searchParams.get('company_id')==='eq.'+otherCompany;return Response.json([{id:other?id(11):id(10),company_id:other?otherCompany:company,conversation_id:other?id(7):conversation,sender_id:other?user:id(40),sender_role:'patient',sequence:1,accepted_at:'2026-11-10T00:00:00Z',kind:'text',body:other?'OTHER_CONTEXT_TEXT':'PRIVATE_CHAT_TEXT',important:false}]);}
  if(name==='my_profile_registration')return Response.json({profile_id:user,display_name:'Synthetic account',registration_state:'approved',identity_state:'unconfirmed'});
  if(name==='my_profile_registration_request')return Response.json({request_id:request,registration_state:'approved'});
  if(name==='my_company_registration_page')return Response.json({request_ids:[],has_more:false,next_cursor:null});
  if(name==='my_connect_memberships'){const response=memberships();if(holdMembership){holdMembership=false;if(init?.signal)aborts.push(init.signal);await new Promise<void>(r=>{released=r;});}return readFails?Response.json({code:'P0001'},{status:400}):Response.json(response);}
  if(name==='my_connect_staff_employer')return Response.json(allowed?{state:'active',company_id:company,name:'Synthetic company A',company_available:true}:{state:'none'});
  if(name==='connect_staff_inbox')return allowed?Response.json(inbox()):Response.json({code:'P0001'},{status:400});
  if(name==='search_connect_companies'||name==='link_patient'){
   if(name==='link_patient'){observedWrites.push(String(init?.body));committedWrites++;}
   if(heldRpc===name){heldRpc=null;if(init?.signal)aborts.push(init.signal);await new Promise<void>(r=>{releaseRpc=r;});}
   return Response.json(name==='link_patient'?id(70):{items:[{company_id:id(71),name:'PRIVATE_OLD_SEARCH_LABEL',address:'Synthetic',phone:'00'}],has_more:false,next_cursor:null});
  }
  if(name==='send_text'){observedWrites.push(String(init?.body));throw Error('No send expected');}
  throw Error('Unexpected synthetic request '+name);
 }});
 const provider={signIn:async()=>({userId:user,accessToken:'fixture.only',refreshToken:'fixture.refresh',expiresAt:clock+60000}),refresh:async()=>{throw Error('Unused');},signUp:async()=>({status:'submitted' as const}),revoke:async()=>{revokes++;return{remoteConfirmed:false};}};
 const app=createAccessRecentControllers({provider,transport,createId:()=>id(++serial),now:()=>clock,schedule,timeoutMs:1000,conversationAccess:{intervalMs:100,timeoutMs:50}});
 return{app,timers,calls,aborts,observedWrites,revokes:()=>revokes,deny:()=>{allowed=false;},allow:()=>{allowed=true;},failRead:(value:boolean)=>{readFails=value;},holdNextMembership:()=>{holdMembership=true;},release:()=>{released?.();released=null;},advance(ms=100){clock+=ms;for(const t of [...timers])if(t.due<=clock){timers.delete(t);t.fn();}},hasHeldRead:()=>released!==null,holdRpc:(name:string)=>{heldRpc=name;},hasHeldRpc:()=>releaseRpc!==null,releaseRpc:()=>{releaseRpc?.();releaseRpc=null;},committedWrites:()=>committedWrites};
}
async function login(f:ReturnType<typeof setup>){assert(await f.app.auth.signIn('synthetic@example.invalid','fixture'));await settled(()=>f.app.members.snapshot().stage==='ready'&&!f.app.members.snapshot().busy);}
async function open(f:ReturnType<typeof setup>){assert(await f.app.members.loadInbox(company));assert.equal(f.app.members.snapshot().inbox.length,4);assert(f.app.members.selectConversation(conversation));await settled(()=>f.app.recent.snapshot().route==='chat');return f.app.recent.snapshot().host!;}
function noPrivateProjection(f:ReturnType<typeof setup>){const m=f.app.members.snapshot();assert.deepEqual(m.inbox,[],'Private client labels must be retired');assert.equal(m.context,null);assert.equal(m.inboxCompany,null);assert.equal(m.managedCompany,null);assert.deepEqual(m.inbox,[]);assert.deepEqual(m.staff,[]);assert.deepEqual(m.results,[]);assert(!JSON.stringify(m).includes('PRIVATE_CLIENT_LABEL'));}

test('live watch denial retires cached private client labels synchronously while Auth remains live',async()=>{
 const f=setup();try{await login(f);const old=await open(f),lease=f.app.auth.currentLease();old.setDraft('PRIVATE_DRAFT');f.holdNextMembership();f.deny();f.advance();
  await settled(()=>f.app.recent.snapshot().route==='unavailable');
  noPrivateProjection(f);assert.equal(old.snapshot().draft,'');assert.deepEqual(old.history.snapshot().messages,[]);assert.equal(f.app.recent.snapshot().host,null);assert.equal(f.app.auth.currentLease(),lease);assert.equal(f.app.auth.snapshot().status,'authenticated');assert.equal(f.revokes(),0);
  await settled(f.hasHeldRead);assert.deepEqual(f.app.members.snapshot().members,[]);f.release();await settled(()=>!f.app.members.snapshot().busy);assert.equal(f.app.recent.snapshot().route,'unavailable');assert.equal(f.app.members.snapshot().members.some(x=>x.companyId===company&&x.role==='staff'),false);
 }finally{f.release();await f.app.dispose();assert.equal(f.timers.size,0);}
});

test('failed role reload keeps private rows empty and warning survives read retry until explicit Back',async()=>{
 const f=setup();try{await login(f);await open(f);f.failRead(true);f.deny();f.advance();await settled(()=>f.app.members.snapshot().stage==='unavailable'&&!f.app.members.snapshot().busy);noPrivateProjection(f);assert.equal(f.app.recent.snapshot().route,'unavailable');assert.equal(f.app.auth.snapshot().status,'authenticated');
  f.failRead(false);assert(await f.app.members.reload());noPrivateProjection(f);assert.equal(f.app.recent.snapshot().route,'unavailable');assert(await f.app.recent.back());assert.equal(f.app.recent.snapshot().route,'memberships');assert.equal(f.observedWrites.length,0);
 }finally{f.release();await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('retired context token cannot clear another company, a fresh same-company selection, or a new lease',async()=>{
 const f=setup();try{await login(f);await open(f);const old=f.app.members.snapshot().context!;assert.equal(f.app.members.retireConversation({...old}),false);
  f.deny();f.advance();await settled(()=>f.app.recent.snapshot().route==='unavailable'&&!f.app.members.snapshot().busy);assert(f.app.members.selectPatient(otherCompany));await settled(()=>f.app.recent.snapshot().route==='chat');const newer=f.app.recent.snapshot().host,m=f.app.members.snapshot();assert.equal(f.app.members.retireConversation(old),false);assert.equal(f.app.members.snapshot(),m);assert.equal(f.app.recent.snapshot().host,newer);
  await f.app.recent.back();f.allow();assert(await f.app.members.reload());await open(f);const fresh=f.app.members.snapshot().context;assert.notEqual(fresh,old);assert.equal(f.app.members.retireConversation(old),false);assert.equal(f.app.members.snapshot().context,fresh);
  await f.app.auth.signOut();await login(f);const nextLease=f.app.auth.currentLease();assert.equal(f.app.members.retireConversation(old),false);assert.equal(f.app.auth.currentLease(),nextLease);
 }finally{await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('held pre-retirement search is aborted and late rows cannot repopulate private projection',async()=>{
 const f=setup();try{await login(f);await open(f);f.holdRpc('search_connect_companies');const read=f.app.members.search('synthetic');await settled(f.hasHeldRpc);const signal=f.aborts.at(-1)!;assert(!signal.aborted);f.deny();f.advance();await settled(()=>f.app.recent.snapshot().route==='unavailable'&&!f.app.members.snapshot().busy);assert(signal.aborted);noPrivateProjection(f);f.releaseRpc();assert.equal(await read,false);await new Promise(r=>setImmediate(r));noPrivateProjection(f);assert.equal(f.app.recent.snapshot().route,'unavailable');
 }finally{f.releaseRpc();await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('aborted in-flight write is not replayed and cancellation does not claim server rollback',async()=>{
 const f=setup();try{await login(f);await open(f);f.holdRpc('link_patient');const write=f.app.members.linkPatientFromEntry(id(72));await settled(f.hasHeldRpc);assert.equal(f.committedWrites(),1);const signal=f.aborts.at(-1)!;f.deny();f.advance();await settled(()=>f.app.recent.snapshot().route==='unavailable'&&!f.app.members.snapshot().busy);assert(signal.aborted);noPrivateProjection(f);f.releaseRpc();assert.equal(await write,false);assert.equal(f.committedWrites(),1);assert.equal(f.observedWrites.length,1);assert.equal(f.app.recent.snapshot().route,'unavailable');
 }finally{f.releaseRpc();await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('private projection is empty before abort listener reenters with logout',async()=>{
 const f=setup();try{await login(f);await open(f);f.holdRpc('search_connect_companies');const pending=f.app.members.search('synthetic');await settled(f.hasHeldRpc);let loggedOut:Promise<unknown>|null=null,seen=false;
  f.aborts.at(-1)!.addEventListener('abort',()=>{noPrivateProjection(f);seen=true;loggedOut=f.app.auth.signOut();},{once:true});f.deny();f.advance();await settled(()=>f.app.auth.snapshot().status==='signed-out');assert(seen);if(loggedOut)await loggedOut;f.releaseRpc();assert.equal(await pending,false);assert.equal(f.app.recent.snapshot().route,'signed-out');assert.equal(f.app.members.snapshot().stage,'signed-out');noPrivateProjection(f);
 }finally{f.releaseRpc();await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('native privacy core settles denial with no cached labels and cannot erase warning during boundary refresh',async()=>{
 const f=setup();let epoch=0,covered=true;
 const privacy=createPrivacyAccessRecentRuntimeCore({createApp:()=>f.app,native:{cover:async()=>({epoch:++epoch,covered:covered=true}),getState:async()=>({epoch,covered}),invalidate:async old=>{if(old!==epoch)return false;epoch++;covered=true;return true;},release:async old=>{if(old!==epoch)return false;covered=false;return true;}},foreground:{current:()=>true,subscribe:()=>()=>{}}});
 try{await login(f);const old=await open(f);await settled(()=>privacy.binding.snapshot().stage==='visible');f.deny();f.advance();await settled(()=>f.app.recent.snapshot().route==='unavailable'&&!f.app.members.snapshot().busy);await settled(()=>privacy.binding.snapshot().stage==='visible');noPrivateProjection(f);assert.equal(old.history.snapshot().messages.length,0);assert.equal(f.app.recent.snapshot().route,'unavailable');assert.equal(f.revokes(),0);
 }finally{privacy.dispose();await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('APP238 contextual Back after denial dismisses warning and falls back to the same company when staff role is absent',async()=>{
 const f=setup(),navigation=createConnectedNavigation(f.app.auth);try{await login(f);assert(navigation.company('inbox',company));await open(f);f.deny();f.advance();await settled(()=>f.app.recent.snapshot().route==='unavailable'&&!f.app.members.snapshot().busy);
  assert(leaveConnectedConversation(navigation,()=>f.app.recent.back(),co=>f.app.members.loadInbox(co)));await settled(()=>navigation.snapshot().screen==='company');assert.equal(navigation.snapshot().companyId,company);assert.equal(f.app.recent.snapshot().route,'memberships');noPrivateProjection(f);assert.equal(f.observedWrites.length,0);
 }finally{navigation.dispose();await f.app.dispose();assert.equal(f.timers.size,0);}
});
