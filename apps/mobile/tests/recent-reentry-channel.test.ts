import test from 'node:test';import assert from 'node:assert/strict';
import {createAccessRecentControllers} from '../src/access-recent-controllers.ts';
import {readFileSync} from 'node:fs';
import {createConnectedNavigation,leaveConnectedConversation} from '../src/connected-navigation.ts';
import {createTextSessionChannel} from '../../../packages/chat-client/src/text-session-channel.ts';
const id=(n:number)=>'8e000000-0000-4000-8000-'+String(n).padStart(12,'0'),user=id(1),company=id(2),conversation=id(3),request=id(4);
async function settled(fn:()=>boolean){for(let n=0;n<100;n++){await new Promise(r=>setImmediate(r));if(fn())return;}throw Error('Local reentry fixture did not settle');}
function setup(role:'patient'|'staff'='patient'){
 const actor=role==='staff'?id(5):user;
 let serial=200,historyReads=0,sends=0,allowed=true;const timers=new Set<ReturnType<typeof setTimeout>>(),calls:string[]=[];
 const schedule=(fn:()=>void,ms:number)=>{const t=setTimeout(()=>{timers.delete(t);fn();},ms);timers.add(t);return()=>{clearTimeout(t);timers.delete(t);};};
 const rows=[{id:id(100),company_id:company,conversation_id:conversation,sender_id:user,sender_role:'patient',sequence:1,accepted_at:'2026-11-09T12:00:00+00:00',kind:'text',body:'Synthetic persisted prior text',important:false}];
 const transport=createTextSessionChannel({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_local_fixture',now:Date.now,schedule,timeoutMs:1000,fetch:async(input,init)=>{
  const url=new URL(String(input));calls.push(url.pathname);const name=url.pathname.split('/').at(-1);
  if(url.pathname==='/auth/v1/user')return Response.json({id:actor,role:'authenticated'});
  if(url.pathname==='/rest/v1/conversations')return Response.json(allowed?[{id:conversation,company_id:company,patient_id:user}]:[]);
  if(url.pathname==='/rest/v1/messages'){historyReads++;assert.equal(url.searchParams.get('conversation_id'),'eq.'+conversation);assert.equal(url.searchParams.get('order'),'sequence.desc');return Response.json([...rows].reverse());}
  if(name==='my_profile_registration')return Response.json({profile_id:actor,display_name:'Synthetic account',registration_state:'approved',identity_state:'confirmed'});
  if(name==='my_profile_registration_request')return Response.json({profile_id:actor,display_name:'Synthetic account',registration_state:'approved',identity_state:'confirmed',request_id:request});
  if(name==='my_company_registration_page')return Response.json({request_ids:[],has_more:false,next_cursor:null});
  if(name==='my_connect_memberships')return Response.json({items:[{company_id:company,name:'Synthetic company',address:'Synthetic',phone:'00',role,state:'active',conversation_id:role==='patient'?conversation:null}],has_more:false,next_cursor:null});
  if(name==='my_connect_staff_employer')return Response.json(role==='staff'?{state:'active',company_id:company,name:'Synthetic company',company_available:true}:{state:'none'});
  if(name==='connect_staff_inbox'){assert.equal(role,'staff');assert.deepEqual(JSON.parse(String(init?.body)),{p_company:company,p_after:null});return Response.json({items:[{company_id:company,conversation_id:conversation,patient_id:user,display_name:'Synthetic patient'}],has_more:false,next_cursor:null});}
  if(name==='send_text'){sends++;const p=JSON.parse(String(init?.body));const row={...rows[0],id:id(100+rows.length),sequence:rows.length+1,sender_id:actor,sender_role:role,body:p.p_body};rows.push(row);return Response.json(row);}
  throw Error('Unexpected local fixture request');
 }});
 const provider={signIn:async()=>({userId:actor,accessToken:'fixture.only',refreshToken:'fixture.refresh',expiresAt:Date.now()+60000}),refresh:async()=>{throw Error('Unused');},signUp:async()=>({status:'submitted' as const}),revoke:async()=>({remoteConfirmed:false})};
 const app=createAccessRecentControllers({provider,transport,createId:()=>id(++serial),now:Date.now,schedule,timeoutMs:1000,conversationAccess:{intervalMs:60000,timeoutMs:1000}});
 return{app,role,actor,rows,calls,timers,reads:()=>historyReads,sends:()=>sends,deny:()=>{allowed=false;}};
}
async function login(f:ReturnType<typeof setup>){assert(await f.app.auth.signIn('synthetic@example.invalid','fixture'));await settled(()=>f.app.members.snapshot().stage==='ready'&&!f.app.members.snapshot().busy);}
async function open(f:ReturnType<typeof setup>){if(f.role==='staff'){assert(await f.app.members.loadInbox(company));assert.equal(f.app.members.snapshot().inbox[0]?.patientId,user);assert(f.app.members.selectConversation(conversation));assert.equal(f.app.members.snapshot().context?.kind,'staff');}else assert(f.app.members.selectPatient(company));await settled(()=>f.app.recent.snapshot().route==='chat');const h=f.app.recent.snapshot().host!;assert.equal(h.history.snapshot().status,'ready');return h;}
async function back(f:ReturnType<typeof setup>){f.app.recent.back();await settled(()=>f.app.recent.snapshot().route==='memberships'&&!f.app.members.snapshot().busy);assert.equal(f.app.members.snapshot().context,null);}
test('real local assembly and channel reload the same persisted fixture rows after repeated Back/reentry',async()=>{
 const f=setup();try{await login(f);let old=await open(f);assert.deepEqual(old.history.snapshot().messages.map(x=>x.id),[id(100)]);old.setDraft('Synthetic unsent draft');
  for(let round=0;round<3;round++){const reads=f.reads();await back(f);assert.equal(old.snapshot().status,'closed');assert.equal(old.history.snapshot().messages.length,0);const next=await open(f);assert.notEqual(next,old);assert.equal(next.snapshot().draft,'');assert.deepEqual(next.history.snapshot().messages.map(x=>[x.id,x.text]),[[id(100),'Synthetic persisted prior text']]);assert.equal(f.reads(),reads+1);old=next;}assert.equal(f.sends(),0);
 }finally{await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('accepted synthetic send is fetched again on same-context reentry without sending twice',async()=>{
 const f=setup();try{await login(f);const old=await open(f);old.setDraft('Synthetic reentry sent once');assert(await old.send());assert.equal(f.sends(),1);assert.equal(old.history.snapshot().messages.length,2);await back(f);const next=await open(f);assert.deepEqual(next.history.snapshot().messages.map(x=>[x.id,x.text]),f.rows.map(x=>[x.id,x.body]));assert.equal(next.snapshot().provisional.length,0);assert.equal(f.sends(),1);
 }finally{await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('new authorization denial on reentry exposes unavailable and does not reuse old rows',async()=>{
 const f=setup();try{await login(f);const old=await open(f);await back(f);const reads=f.reads();f.deny();assert(f.app.members.selectPatient(company));await settled(()=>f.app.recent.snapshot().route==='unavailable');assert.equal(f.app.recent.snapshot().host,null);assert.equal(old.history.snapshot().messages.length,0);assert.equal(f.reads(),reads);assert.equal(f.sends(),0);
 }finally{await f.app.dispose();assert.equal(f.timers.size,0);}
});

test('staff inbox send and repeated same-conversation reentry reload both authors without resend',async()=>{
 const f=setup('staff');try{await login(f);assert.equal(f.app.members.selectPatient(company),false);let old=await open(f);assert.deepEqual(old.history.snapshot().messages.map(x=>[x.senderId,x.senderRole]),[[user,'patient']]);old.setDraft('Synthetic staff reply sent once');assert(await old.send());assert.equal(f.sends(),1);assert.deepEqual(old.history.snapshot().messages.map(x=>[x.senderId,x.senderRole]),[[user,'patient'],[f.actor,'staff']]);
  for(let round=0;round<3;round++){const reads=f.reads();await back(f);assert.equal(old.snapshot().status,'closed');assert.equal(old.history.snapshot().messages.length,0);const next=await open(f);assert.notEqual(next,old);assert.deepEqual(next.history.snapshot().messages.map(x=>[x.id,x.text,x.senderId,x.senderRole]),f.rows.map(x=>[x.id,x.body,x.sender_id,x.sender_role]));assert.equal(f.reads(),reads+1);assert.equal(next.snapshot().provisional.length,0);assert.equal(f.sends(),1);old=next;}
  assert.equal(f.calls.filter(x=>x.endsWith('/connect_staff_inbox')).length,4);
 }finally{await f.app.dispose();assert.equal(f.timers.size,0);}
});

test('contextual staff Back exits the cleared inbox route and explicit reopen refetches its rows',async()=>{
 const f=setup('staff'),navigation=createConnectedNavigation(f.app.auth);try{await login(f);assert(navigation.company('inbox',company));const old=await open(f);assert.equal(f.app.members.snapshot().inbox.length,1);const inboxReads=f.calls.filter(x=>x.endsWith('/connect_staff_inbox')).length;
  assert(leaveConnectedConversation(navigation,()=>f.app.recent.back()));await settled(()=>!f.app.members.snapshot().busy);assert.equal(old.snapshot().status,'closed');assert.equal(navigation.snapshot().screen,'conversations');assert.equal(navigation.snapshot().companyId,null);assert.equal(f.app.members.snapshot().inboxCompany,null);assert.equal(f.app.members.snapshot().inbox.length,0);assert.equal(f.calls.filter(x=>x.endsWith('/connect_staff_inbox')).length,inboxReads);assert.equal(f.app.members.snapshot().members[0]?.role,'staff');
  assert(navigation.company('inbox',company));const next=await open(f);assert.deepEqual(next.history.snapshot().messages.map(x=>x.id),[id(100)]);assert.equal(f.calls.filter(x=>x.endsWith('/connect_staff_inbox')).length,inboxReads+1);assert.equal(f.sends(),0);
 }finally{navigation.dispose();await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('contextual Back preserves patient company and Conversations return routes',async()=>{
 for(const screen of ['company','conversations'] as const){const f=setup(),navigation=createConnectedNavigation(f.app.auth);try{await login(f);assert(screen==='company'?navigation.company('company',company):navigation.go('conversations'));await open(f);assert(leaveConnectedConversation(navigation,()=>f.app.recent.back()));await settled(()=>!f.app.members.snapshot().busy);assert.equal(navigation.snapshot().screen,screen);assert.equal(navigation.snapshot().companyId,screen==='company'?company:null);assert.equal((await open(f)).history.snapshot().messages[0]?.id,id(100));assert.equal(f.sends(),0);}finally{navigation.dispose();await f.app.dispose();assert.equal(f.timers.size,0);}}
});
test('contextual Back cannot act after logout or a synchronous lease change during navigation',async()=>{
 for(const during of [false,true]){const f=setup('staff'),navigation=createConnectedNavigation(f.app.auth);let calls=0,logout:Promise<unknown>|null=null;try{await login(f);assert(navigation.company('inbox',company));await open(f);let stop=()=>{};if(during)stop=navigation.subscribe(()=>{if(navigation.snapshot().screen==='conversations')logout=f.app.auth.signOut();});else await f.app.auth.signOut();assert.equal(leaveConnectedConversation(navigation,()=>{calls++;f.app.recent.back();}),false);stop();if(logout)await logout;assert.equal(calls,0);assert.equal(f.app.auth.currentLease(),null);assert.equal(navigation.snapshot().screen,'companies');assert.equal(f.app.recent.snapshot().host,null);}finally{navigation.dispose();await f.app.dispose();assert.equal(f.timers.size,0);}}
});
test('visible and Android hardware Back both use the shared contextual helper',()=>{
 const source=readFileSync(new URL('../previews/connected-membership-management.android.tsx',import.meta.url),'utf8');assert.equal(source.split('leaveConnectedConversation(runtime.navigation,()=>app.recent.back(),(co,query,onlyUnread)=>app.members.loadInbox(co,query,onlyUnread),app.members.snapshot().inboxQuery,app.members.snapshot().inboxOnlyUnread===true)').length-1,2);
});


test('staff Back keeps the selected company client list and refetches it before reentry',async()=>{
 const f=setup('staff'),navigation=createConnectedNavigation(f.app.auth);
 try{
  await login(f);assert(navigation.company('inbox',company));const old=await open(f);const reads=f.calls.filter(x=>x.endsWith('/connect_staff_inbox')).length;
  assert(leaveConnectedConversation(navigation,()=>f.app.recent.back(),co=>f.app.members.loadInbox(co)));
  assert.equal(navigation.snapshot().screen,'inbox','Back must stay in the selected company client list');
  assert.equal(navigation.snapshot().companyId,company);assert.equal(old.snapshot().status,'closed');assert.equal(old.history.snapshot().messages.length,0);
  await settled(()=>!f.app.members.snapshot().busy&&f.app.members.snapshot().inboxCompany===company);
  assert.equal(f.app.members.snapshot().context,null);assert.equal(f.app.members.snapshot().inbox.length,1);
  assert.equal(f.calls.filter(x=>x.endsWith('/connect_staff_inbox')).length,reads+1);
  assert(f.app.members.selectConversation(conversation));await settled(()=>f.app.recent.snapshot().route==='chat');
  const next=f.app.recent.snapshot().host!;assert.notEqual(next,old);assert.deepEqual(next.history.snapshot().messages.map(x=>x.id),[id(100)]);assert.equal(f.sends(),0);
 }finally{navigation.dispose();await f.app.dispose();assert.equal(f.timers.size,0);}
});

for(const role of ['patient','staff'] as const)test('normal '+role+' Back avoids redundant membership reads while retiring all private content and fetching staff inbox fresh',async t=>{
 const f=setup(role),navigation=createConnectedNavigation(f.app.auth);
 try{
  await login(f);assert(role==='staff'?navigation.company('inbox',company):navigation.go('conversations'));
  const old=await open(f),before=f.calls.length,scope=f.app.members.snapshot().scopeKey;
  assert(leaveConnectedConversation(navigation,()=>f.app.recent.back(),co=>f.app.members.loadInbox(co)));
  await settled(()=>f.app.recent.snapshot().route==='memberships'&&!f.app.members.snapshot().busy&&(role==='patient'||f.app.members.snapshot().inboxCompany===company));
  const paths=f.calls.slice(before),membershipReads=paths.filter(p=>p.endsWith('/my_connect_memberships')).length,hintReads=paths.filter(p=>p.endsWith('/my_connect_staff_employer')).length,inboxReads=paths.filter(p=>p.endsWith('/connect_staff_inbox')).length;
  t.diagnostic(JSON.stringify({role,membershipReads,hintReads,inboxReads}));
  assert.equal(membershipReads,0);assert.equal(hintReads,0);assert.equal(inboxReads,role==='staff'?1:0);
  assert.equal(old.snapshot().status,'closed');assert.deepEqual(old.history.snapshot().messages,[]);assert.equal(f.app.recent.snapshot().host,null);assert.equal(f.app.members.snapshot().context,null);assert(f.app.members.snapshot().scopeKey>scope);
  assert.equal(f.app.members.snapshot().members[0]?.companyId,company);
  const historyBefore=f.reads();await open(f);assert.equal(f.reads(),historyBefore+1,'Reentry still fetches authorized history');assert.equal(f.sends(),0);
 }finally{navigation.dispose();await f.app.dispose();assert.equal(f.timers.size,0);}
});

for(const role of ['patient','staff'] as const)test('background '+role+' resumes only after fresh authorization, preserving own draft without sending',async()=>{
 const f=setup(role);try{await login(f);const old=await open(f);old.setDraft('Synthetic suspended draft');const reads=f.reads();
 f.app.suspend();f.app.suspend();assert.equal(old.snapshot().status,'closed');assert.deepEqual(old.history.snapshot().messages,[]);assert.equal(f.app.recent.snapshot().host,null);
 f.app.resume();await new Promise(r=>setTimeout(r,100));f.app.suspend();f.app.resume();await new Promise(r=>setTimeout(r,2100));await settled(()=>f.app.recent.snapshot().route==='chat');const next=f.app.recent.snapshot().host!;
 assert.notEqual(next,old);assert.equal(next.snapshot().draft,'Synthetic suspended draft');assert.equal(f.reads(),reads+1);assert.equal(f.sends(),0);
 }finally{await f.app.dispose();assert.equal(f.timers.size,0);}
});
test('background recovery cannot restore draft after logout or access denial',async()=>{
 for(const reason of ['logout','denied']){const f=setup();try{await login(f);const old=await open(f);old.setDraft('Private draft');f.app.suspend();
 if(reason==='logout')await f.app.auth.signOut();else f.deny();f.app.resume();await new Promise(r=>setTimeout(r,2100));
 assert.equal(f.app.recent.snapshot().host,null);assert.equal(f.sends(),0);assert.equal(old.history.snapshot().messages.length,0);
 }finally{await f.app.dispose();assert.equal(f.timers.size,0);}}
});
