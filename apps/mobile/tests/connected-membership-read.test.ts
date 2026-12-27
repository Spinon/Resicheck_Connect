import test from 'node:test';
import assert from 'node:assert/strict';
import {connectedMembershipReadConfig,createConnectedMembershipRead} from '../src/connected-membership-read.ts';

const config={schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',publishableKey:'sb_publishable_local_read_admission_only'};
const id=(n:number)=>'e1000000-0000-4000-8000-'+String(n).padStart(12,'0');
const patient=id(1),staff=id(2),other=id(3),companyA=id(10),companyB=id(11),conversationA=id(20),conversationB=id(21),conversationOther=id(22);
const schedule=(fn:()=>void,ms:number)=>{const timer=setTimeout(fn,ms);return()=>clearTimeout(timer);};
const signal=()=>new AbortController().signal;
async function wait(check:()=>boolean){for(let n=0;n<200;n++){if(check())return;await new Promise(resolve=>setImmediate(resolve));}throw Error('Injected read factory did not settle');}

/** Test-only in-memory responses. Approved profile/active memberships are
 * counterfactual gate inputs, never identity/representation verification or an
 * implemented activation policy. No remote server, SQL, write protocol or UI. */
function fixture(pendingProfile=false){
 let sequence=100,held:((response:Response)=>void)|null=null,holdMessages=false,denyReads=false;
 const calls:{path:string;signal:AbortSignal|null|undefined}[]=[],tokens=new Map<string,string>();
 const company=(co:string,role:string,conversation:string|null)=>({company_id:co,name:'Empresa fictícia '+(co===companyA?'A':'B'),address:'Rua fictícia',phone:'0000000000',role,state:'active',conversation_id:conversation});
 const rows=(cv:string,co:string,user:string,count:number)=>Array.from({length:count},(_,index)=>({id:id(1000+(cv===conversationA?0:cv===conversationB?100:200)+index),company_id:co,conversation_id:cv,sender_id:user,sender_role:'patient',sequence:index+1,accepted_at:'2026-11-09T00:00:00.000+00:00',kind:'text',body:'Mensagem fictícia '+String(index+1),important:false}));
 const all=[...rows(conversationA,companyA,patient,26),...rows(conversationB,companyB,patient,1),...rows(conversationOther,companyA,other,1)];
 const native:typeof fetch=async(input,init)=>{
  const url=new URL(String(input)),path=url.pathname+url.search;calls.push({path,signal:init?.signal});const body=init?.body?JSON.parse(String(init.body)):{};
  if(url.pathname==='/auth/v1/token'){const user=body.email.startsWith('staff')?staff:body.email.startsWith('other')?other:patient,token='fixture.read.'+String(++sequence);tokens.set(token,user);return Response.json({access_token:token,refresh_token:'fixture-refresh',expires_in:3600,token_type:'bearer',user:{id:user,role:'authenticated'}});}
  if(url.pathname==='/auth/v1/signup')return Response.json({id:other});
  const user=tokens.get(new Headers(init?.headers).get('authorization')?.slice(7)??'');
  if(url.pathname==='/auth/v1/logout'){return new Response(null,{status:204});}
  if(url.pathname==='/auth/v1/user')return Response.json({id:user,role:'authenticated'});
  if(denyReads)throw Error('Private injected backend diagnostic');
  const name=url.pathname.split('/').at(-1);
  if(name==='my_profile_registration')return Response.json({profile_id:user,display_name:'Pessoa fictícia',registration_state:pendingProfile?'pending':'approved',identity_state:'unconfirmed'});
  if(name==='my_profile_registration_request')return Response.json({request_id:id(50),registration_state:pendingProfile?'pending':'approved'});
  if(name==='my_company_registration_page')return Response.json({request_ids:[],has_more:false,next_cursor:null});
  if(name==='my_connect_memberships')return Response.json({items:user===patient?[company(companyA,'patient',conversationA),company(companyB,'patient',conversationB)]:user===staff?[company(companyA,'staff',null)]:[],has_more:false,next_cursor:null});
  if(name==='my_connect_staff_employer')return Response.json(user===staff?{state:'active',company_id:companyA,name:'Empresa fictícia A',company_available:true}:{state:'none'});
  if(name==='connect_staff_inbox')return user===staff&&body.p_company===companyA?Response.json({items:[{company_id:companyA,conversation_id:conversationA,patient_id:patient,display_name:'Pessoa fictícia A'},{company_id:companyA,conversation_id:conversationOther,patient_id:other,display_name:'Pessoa fictícia B'}],has_more:false,next_cursor:null}):Response.json({code:'P0001'},{status:400});
  const co=url.searchParams.get('company_id')?.slice(3),cv=(url.searchParams.get(url.pathname.endsWith('conversations')?'id':'conversation_id')??'').slice(3);
  const permitted=user===patient&&[conversationA,conversationB].includes(cv)||user===staff&&co===companyA&&[conversationA,conversationOther].includes(cv);
  if(!permitted)return Response.json([]);
  if(url.pathname==='/rest/v1/conversations')return Response.json([{id:cv,company_id:co,patient_id:cv===conversationOther?other:patient}]);
  if(url.pathname==='/rest/v1/messages'){
   const before=url.searchParams.get('sequence')?.slice(3),selected=all.filter(row=>row.company_id===co&&row.conversation_id===cv&&(!before||row.sequence<Number(before))).sort((a,b)=>b.sequence-a.sequence).slice(0,26);
   if(holdMessages){holdMessages=false;return new Promise<Response>(resolve=>{held=()=>resolve(Response.json(selected));});}return Response.json(selected);
  }
  throw Error('Outside injected read fixture');
 };
 const deps={publicConfig:{...config},fetch:native,createId:()=>id(++sequence),now:Date.now,schedule,timeoutMs:1000};
 return{create:()=>createConnectedMembershipRead(deps),deps,calls,hold(){holdMessages=true;},held:()=>held!==null,release(){held?.(Response.json([]));held=null;},deny(){denyReads=true;}};
}
async function login(app:ReturnType<typeof createConnectedMembershipRead>,email='patient@example.invalid'){
 assert(await app.auth.signIn(email,'synthetic-password'));await wait(()=>!app.registration.snapshot().busy&&!app.members.snapshot().busy&&['ready','registration'].includes(app.members.snapshot().stage));
}
async function chat(app:ReturnType<typeof createConnectedMembershipRead>){await wait(()=>app.recent.snapshot().route==='chat'&&app.recent.snapshot().host?.history.snapshot().status==='ready');return app.recent.snapshot().host!;}

test('fixed Connect config is copied, explicit dependencies are required and construction initiates no I/O',async()=>{
 const f=fixture(),copy=connectedMembershipReadConfig(f.deps.publicConfig),app=f.create();try{
  f.deps.publicConfig.projectUrl='https://other.example.invalid';assert.equal(copy.projectUrl,config.projectUrl);assert(Object.isFrozen(copy));assert.equal(f.calls.length,0);assert.equal('approveProfileFixture' in app,false);
  for(const patch of [{fetch:undefined},{timeoutMs:0},{timeoutMs:60001},{createId:undefined},{publicConfig:{...config,serviceRole:'forbidden'}},{publicConfig:{...config,projectRef:'abcdefghijklmnopqrst'}},{publicConfig:{...config,publishableKey:'sb_secret_forbidden'}}])assert.throws(()=>createConnectedMembershipRead({...f.deps,...patch} as never),{message:'Membership read configuration unavailable'});
 }finally{await app.dispose();}
});

test('one verified factory lease discovers patient A/B and reads paged history, clearing old company synchronously',async()=>{
 const f=fixture(),app=f.create();try{
  await login(app);assert.equal(app.registration.snapshot().profile?.kind,'profile');assert.equal(app.members.snapshot().members.length,2);assert.equal(f.calls.filter(call=>call.path==='/auth/v1/user').length,1);
  const lease=app.auth.currentLease();assert(lease);assert(app.members.selectPatient(companyA));const a=await chat(app);assert.equal(a.history.snapshot().messages.length,25);assert.equal(a.history.snapshot().hasOlder,true);
  assert(await a.loadOlder());assert.equal(a.history.snapshot().messages.length,26);assert.equal(a.history.snapshot().hasOlder,false);
  assert(app.members.selectPatient(companyB));assert.equal(a.snapshot().status,'closed');assert.equal(a.history.snapshot().messages.length,0);const b=await chat(app);assert.equal(b.history.snapshot().messages.length,1);assert(b.history.snapshot().messages.every(row=>row.companyId===companyB));assert.equal(app.auth.currentLease(),lease);
  assert(f.calls.every(call=>!call.path.includes('/rpc/send')&&!call.path.includes('/rpc/link')&&!call.path.includes('/rpc/set_')));
 }finally{await app.dispose();}
});

test('staff inbox opens another patient in its own company and unrelated inbox is locally/API-fixture denied',async()=>{
 const f=fixture(),app=f.create();try{
  await login(app,'staff@example.invalid');assert(await app.members.loadInbox(companyA));assert(app.members.selectConversation(conversationOther));const host=await chat(app);assert.equal(host.history.snapshot().messages.length,1);assert(host.history.snapshot().messages.every(row=>row.conversationId===conversationOther));
  const before=f.calls.length;assert.equal(await app.members.loadInbox(companyB),false);assert.equal(f.calls.length,before);
  assert.deepEqual(await app.auth.currentLease()!.membership({name:'connect_staff_inbox',params:{p_company:companyB,p_after:null}},signal()),{data:null,error:{code:'P0001'}});assert.equal(app.recent.snapshot().host,host);
 }finally{await app.dispose();}
});

test('pending profile never starts membership discovery and injected errors have no synthetic recovery',async()=>{
 const f=fixture(true),app=f.create();try{await login(app);assert.equal(app.members.snapshot().stage,'registration');assert.equal(app.recent.snapshot().host,null);assert(!f.calls.some(call=>call.path.includes('my_connect_')||call.path.includes('/rest/v1/messages')));}finally{await app.dispose();}
 const failed=fixture();failed.deny();const blocked=failed.create();try{assert(await blocked.auth.signIn('patient@example.invalid','synthetic-password'));await wait(()=>!blocked.registration.snapshot().busy);assert.equal(blocked.registration.snapshot().profile,null);assert.equal(blocked.registration.snapshot().notice,'unavailable');assert.equal(blocked.members.snapshot().members.length,0);assert(!JSON.stringify(blocked.registration.snapshot()).includes('Private injected'));}finally{await blocked.dispose();}
});

test('late ignored-abort read cannot cross logout into another account',async()=>{
 const f=fixture(),app=f.create();try{
  await login(app);f.hold();assert(app.members.selectPatient(companyA));await wait(f.held);const request=f.calls.findLast(call=>call.path.startsWith('/rest/v1/messages?'));assert(request?.signal);
  await app.auth.signOut();assert.equal(request.signal.aborted,true);assert.equal(app.members.snapshot().members.length,0);assert.equal(app.recent.snapshot().host,null);
  await login(app,'other@example.invalid');const state=app.members.snapshot();f.release();await new Promise(resolve=>setImmediate(resolve));assert.equal(app.members.snapshot(),state);assert.equal(app.members.snapshot().members.length,0);assert.equal(app.recent.snapshot().host,null);
 }finally{f.release();await app.dispose();}
});

test('dispose is idempotent, clears history immediately and never reuses provider after close',async()=>{
 const f=fixture(),app=f.create();await login(app);assert(app.members.selectPatient(companyA));const host=await chat(app);
 const first=app.dispose();assert.equal(app.dispose(),first);assert.equal(host.snapshot().status,'closed');assert.equal(host.history.snapshot().messages.length,0);assert.equal(app.auth.currentLease(),null);assert.equal((await first).closed,true);
 assert.equal(f.calls.filter(call=>call.path==='/auth/v1/logout?scope=local').length,1);const count=f.calls.length;assert.equal(await app.auth.signIn('patient@example.invalid','synthetic-password'),false);assert.equal(f.calls.length,count);
});
