import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnectedMembershipManagement} from '../src/connected-membership-management.ts';

const config={schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',publishableKey:'sb_publishable_local_management_fixture_only'};
const id=(n:number)=>'e2000000-0000-4000-8000-'+String(n).padStart(12,'0');
const patient=id(1),applicant=id(2),manager=id(3),otherManager=id(4),companyA=id(10),companyB=id(11),conversation=id(20);
type State='pending'|'active'|'revoked';
type Row={company_id:string;user_id:string;role:'patient'|'staff'|'manager';state:State;conversation_id:string|null};
type Call={path:string;body:Record<string,unknown>;user:string|undefined};
const schedule=(fn:()=>void,ms:number)=>{const timer=setTimeout(fn,ms);return()=>clearTimeout(timer);};
async function wait(check:()=>boolean){for(let n=0;n<300;n++){if(check())return;await new Promise(resolve=>setImmediate(resolve));}throw Error('Injected management factory did not settle');}

/** Counterfactual approved-profile responses exercise client assembly only.
 * This fixture neither implements activation nor proves SQL/RLS, identity,
 * production authorization, Android behavior or real HTTP 204 handling. */
function fixture(initialStaff?:State,pendingProfile=false){
 let sequence=100,loseRequestAck=false;
 const rows:Row[]=[{company_id:companyA,user_id:manager,role:'manager',state:'active',conversation_id:null},{company_id:companyB,user_id:otherManager,role:'manager',state:'active',conversation_id:null}];
 if(initialStaff)rows.push({company_id:companyA,user_id:applicant,role:'staff',state:initialStaff,conversation_id:null});
 const calls:Call[]=[],tokens=new Map<string,string>(),names:Record<string,string>={patient,applicant,manager,othermanager:otherManager};
 const company=(co:string)=>({company_id:co,name:'Empresa sintetica '+(co===companyA?'A':'B'),address:'Rua sintetica',phone:'0000000000'});
 const page=(items:unknown[])=>Response.json({items,has_more:false,next_cursor:null});
 const denied=()=>Response.json({code:'P0001',message:'Private injected diagnostic never for UI'},{status:400});
 const native:typeof fetch=async(input,init)=>{
  const url=new URL(String(input)),body=init?.body?JSON.parse(String(init.body)):{};
  const user=tokens.get(new Headers(init?.headers).get('authorization')?.slice(7)??'');calls.push({path:url.pathname+url.search,body,user});
  assert.equal(url.origin,config.projectUrl);
  if(url.pathname==='/auth/v1/token'){
   const subject=names[String(body.email).split('@')[0]];assert(subject);const token='fixture.management.'+String(++sequence);tokens.set(token,subject);
   return Response.json({access_token:token,refresh_token:'fixture-refresh',expires_in:3600,token_type:'bearer',user:{id:subject,role:'authenticated'}});
  }
  if(url.pathname==='/auth/v1/user')return Response.json({id:user,role:'authenticated'});
  if(url.pathname==='/auth/v1/logout')return new Response(null,{status:204});
  assert(user,'business I/O requires the authenticated fixture lease');
  const name=url.pathname.split('/').at(-1);
  if(name==='my_profile_registration')return Response.json({profile_id:user,display_name:'Pessoa sintetica',registration_state:pendingProfile?'pending':'approved',identity_state:'unconfirmed'});
  if(name==='my_profile_registration_request')return Response.json({request_id:id(50),registration_state:pendingProfile?'pending':'approved'});
  if(name==='my_company_registration_page')return Response.json({request_ids:[],has_more:false,next_cursor:null});
  if(name==='my_connect_memberships')return page(rows.filter(r=>r.user_id===user).map(({user_id:_,...r})=>({...company(r.company_id),role:r.role,state:r.state,conversation_id:r.conversation_id})));
  if(name==='my_connect_staff_employer'){
   const r=rows.find(r=>r.user_id===user&&r.role==='staff'&&r.state==='active');
   return Response.json(r?{state:'active',company_id:r.company_id,name:company(r.company_id).name,company_available:true}:{state:'none'});
  }
  if(name==='search_connect_companies')return page([company(companyA),company(companyB)]);
  if(name==='managed_connect_staff'){
   if(!rows.some(r=>r.user_id===user&&r.company_id===body.p_company&&r.role==='manager'&&r.state==='active'))return denied();
   return page(rows.filter(r=>r.company_id===body.p_company&&r.role==='staff').map(r=>({company_id:r.company_id,user_id:r.user_id,display_name:'Funcionario sintetico',state:r.state})));
  }
  if(name==='link_patient'){
   if(body.p_company!==companyA)return denied();
   if(!rows.some(r=>r.user_id===user&&r.company_id===companyA&&r.role==='patient'))rows.push({company_id:companyA,user_id:user,role:'patient',state:'active',conversation_id:conversation});
   return Response.json(conversation);
  }
  if(name==='request_staff'){
   const existing=rows.find(r=>r.user_id===user&&r.company_id===body.p_company&&r.role==='staff');
   if(body.p_company!==companyA||existing?.state==='revoked')return denied();
   if(!existing)rows.push({company_id:companyA,user_id:user,role:'staff',state:'pending',conversation_id:null});
   if(loseRequestAck){loseRequestAck=false;throw Error('Private injected ACK loss');}
   return new Response(null,{status:204});
  }
  if(name==='approve_staff'||name==='revoke_staff'){
   const target=rows.find(r=>r.user_id===body.p_user&&r.company_id===body.p_company&&r.role==='staff');
   if(!rows.some(r=>r.user_id===user&&r.company_id===body.p_company&&r.role==='manager'&&r.state==='active')||!target||name==='approve_staff'&&target.state!=='pending'||name==='revoke_staff'&&target.state==='revoked')return denied();
   target.state=name==='approve_staff'?'active':'revoked';return new Response(null,{status:204});
  }
  if(name==='connect_staff_inbox')return rows.some(r=>r.user_id===user&&r.company_id===body.p_company&&r.role==='staff'&&r.state==='active')?page([{company_id:companyA,conversation_id:conversation,patient_id:patient,display_name:'Paciente sintetico'}]):denied();
  if(url.pathname==='/rest/v1/conversations')return Response.json([{id:conversation,company_id:companyA,patient_id:patient}]);
  if(url.pathname==='/rest/v1/messages')return Response.json([]);
  throw Error('Outside injected management fixture');
 };
 const app=createConnectedMembershipManagement({publicConfig:config,fetch:native,createId:()=>id(++sequence),now:Date.now,schedule,timeoutMs:1000});
 return{app,calls,rows,loseNextRequestAck(){loseRequestAck=true;},rpcCount:(name:string)=>calls.filter(c=>c.path==='/rest/v1/rpc/'+name).length};
}
type App=ReturnType<typeof createConnectedMembershipManagement>;
async function login(app:App,actor='patient'){
 assert(await app.auth.signIn(actor+'@example.invalid','synthetic-test-password'));
 await wait(()=>!app.registration.snapshot().busy&&!app.members.snapshot().busy&&['ready','registration'].includes(app.members.snapshot().stage));
}

test('management factory uses one verified lease for search, UUID patient link, reload and new context',async()=>{
 const f=fixture(),{app}=f;try{
  assert.equal(f.calls.length,0);await login(app);const lease=app.auth.currentLease();assert(lease);const profile=app.registration.snapshot().profile;assert(profile?.kind==='profile');assert.equal(profile.identity,'unconfirmed');
  assert(await app.members.search('Empresa sintetica'));assert.equal(app.members.snapshot().results.length,2);
  assert(await app.members.linkPatient(companyA));assert.equal(f.rpcCount('link_patient'),1);
  assert.deepEqual(f.calls.find(c=>c.path.endsWith('/link_patient'))?.body,{p_company:companyA});
  const linked=app.members.snapshot().members.find(r=>r.companyId===companyA);assert.equal(linked?.role,'patient');assert.equal(linked?.state,'active');assert.equal(linked?.conversationId,conversation);
  assert(app.members.selectPatient(companyA));assert.equal(app.members.snapshot().context?.conversationId,conversation);
  await wait(()=>app.recent.snapshot().route==='chat'&&app.recent.snapshot().host?.history.snapshot().status==='ready');
  assert.equal(app.auth.currentLease(),lease);assert.equal(f.calls.filter(c=>c.path==='/auth/v1/user').length,1);
 }finally{await app.dispose();}
});

test('staff request consumes empty 204 and reloads pending without authorizing an inbox',async()=>{
 const f=fixture(),{app}=f;try{
  await login(app,'applicant');assert(await app.members.search('Empresa sintetica'));assert(await app.members.requestStaff(companyA));
  assert.equal(app.members.snapshot().members[0]?.state,'pending');assert.equal(app.members.snapshot().staffEmployer?.state,'none');assert.equal(app.members.snapshot().notice,'updated');
  const count=f.calls.length;assert.equal(await app.members.loadInbox(companyA),false);assert.equal(f.calls.length,count);assert.equal(app.recent.snapshot().host,null);
  const reply=await app.auth.currentLease()!.membership({name:'connect_staff_inbox',params:{p_company:companyA,p_after:null}},new AbortController().signal);assert.deepEqual(reply,{data:null,error:{code:'P0001'}});
  assert.equal(f.rpcCount('request_staff'),1);
 }finally{await app.dispose();}
});

test('own manager approval accepts empty 204, refreshes state and staff can discover own inbox',async()=>{
 const f=fixture('pending'),{app}=f;try{
  await login(app,'manager');assert(await app.members.loadTeam(companyA));assert.equal(app.members.snapshot().staff[0]?.state,'pending');
  assert(await app.members.approveStaff(applicant));assert.equal(f.rpcCount('approve_staff'),1);assert.equal(app.members.snapshot().notice,'updated');
  assert(await app.members.loadTeam(companyA));assert.equal(app.members.snapshot().staff[0]?.state,'active');
  await app.auth.signOut();await login(app,'applicant');assert.equal(app.members.snapshot().staffEmployer?.state,'active');assert(await app.members.loadInbox(companyA));assert.equal(app.members.snapshot().inbox[0]?.conversationId,conversation);
 }finally{await app.dispose();}
});

test('captured revocation is cancelled/reset without I/O; a fresh confirmation consumes one 204 and revokes',async()=>{
 const f=fixture('active'),{app}=f;try{
  await login(app,'manager');assert(await app.members.loadTeam(companyA));const cancelled=app.members.bindRevokeConfirmation(applicant);assert(cancelled);cancelled.cancel();assert.equal(await cancelled.confirm(),false);assert.equal(f.rpcCount('revoke_staff'),0);
  const stale=app.members.bindRevokeConfirmation(applicant);assert(stale);app.suspend();assert.equal(app.members.snapshot().stage,'paused');app.resume();await wait(()=>app.members.snapshot().stage==='ready'&&!app.members.snapshot().busy);assert.equal(await stale.confirm(),false);assert.equal(f.rpcCount('revoke_staff'),0);
  assert(await app.members.loadTeam(companyA));const fresh=app.members.bindRevokeConfirmation(applicant);assert(fresh);assert(await fresh.confirm());assert.equal(await fresh.confirm(),false);assert.equal(f.rpcCount('revoke_staff'),1);
  assert(await app.members.loadTeam(companyA));assert.equal(app.members.snapshot().staff[0]?.state,'revoked');
  await app.auth.signOut();await login(app,'applicant');assert.equal(app.members.snapshot().members[0]?.state,'revoked');assert.equal(await app.members.loadInbox(companyA),false);
 }finally{await app.dispose();}
});

test('wrong-company manager action is locally fenced and an explicit fixture denial stays safe',async()=>{
 const f=fixture('pending'),{app}=f;try{
  await login(app,'othermanager');const before=f.calls.length;assert.equal(await app.members.loadTeam(companyA),false);assert.equal(await app.members.approveStaff(applicant),false);assert.equal(f.calls.length,before);
  const reply=await app.auth.currentLease()!.membership({name:'approve_staff',params:{p_company:companyA,p_user:applicant}},new AbortController().signal);assert.deepEqual(reply,{data:null,error:{code:'P0001'}});
  assert.equal(f.rows.find(r=>r.user_id===applicant)?.state,'pending');assert(!JSON.stringify(app.members.snapshot()).includes('Private injected'));assert.equal(f.rpcCount('approve_staff'),1);
 }finally{await app.dispose();}
});

test('lost request ACK is uncertain, reconciles pending through reads and never retries the write',async()=>{
 const f=fixture(),{app}=f;try{
  await login(app,'applicant');assert(await app.members.search('Empresa sintetica'));f.loseNextRequestAck();assert.equal(await app.members.requestStaff(companyA),false);
  assert.equal(app.members.snapshot().notice,'uncertain');assert.equal(app.members.snapshot().members[0]?.state,'pending');assert.equal(f.rpcCount('request_staff'),1);assert(!JSON.stringify(app.members.snapshot()).includes('Private injected'));
  assert(await app.members.reload());await new Promise(resolve=>setImmediate(resolve));assert.equal(f.rpcCount('request_staff'),1);assert.equal(app.recent.snapshot().host,null);
 }finally{await app.dispose();}
});

test('pending registration never enables management discovery or mutations',async()=>{
 const f=fixture(undefined,true),{app}=f;try{
  await login(app);assert.equal(app.members.snapshot().stage,'registration');const before=f.calls.length;assert.equal(await app.members.search('Empresa sintetica'),false);assert.equal(await app.members.linkPatient(companyA),false);assert.equal(await app.members.requestStaff(companyA),false);assert.equal(f.calls.length,before);
  assert(!f.calls.some(c=>c.path.includes('my_connect_')||c.path.includes('search_connect_')));
 }finally{await app.dispose();}
});
