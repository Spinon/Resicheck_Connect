import test from 'node:test';import assert from 'node:assert/strict';
import {createConnectedMembershipManagement} from '../src/connected-membership-management.ts';
const id=(n:number)=>'ea000000-0000-4000-8000-'+String(n).padStart(12,'0');
// Injected HTTP contract only: no Auth/SQL/RLS/browser/real-tenant claim.
test('web assembly binds inbox/search/counts to one lease, rejects foreign context and clears on suspension',async()=>{
 const actor=id(1),company=id(2),conversation=id(3),calls:{path:string;body:any}[]=[];
 const config={schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',publishableKey:'sb_publishable_web_contract_fixture_only'};
 const page=(items:unknown[])=>Response.json({items,has_more:false,next_cursor:null});
 const fetcher:typeof fetch=async(input,init)=>{
  const url=new URL(String(input)),body=init?.body?JSON.parse(String(init.body)):{};calls.push({path:url.pathname,body});
  if(url.pathname==='/auth/v1/token')return Response.json({access_token:'fixture.web.lease',refresh_token:'fixture-web-refresh',expires_in:3600,token_type:'bearer',user:{id:actor,role:'authenticated'}});
  if(url.pathname==='/auth/v1/user')return Response.json({id:actor,role:'authenticated'});
  if(url.pathname==='/auth/v1/logout')return new Response(null,{status:204});
  assert.equal(new Headers(init?.headers).get('authorization'),'Bearer fixture.web.lease');
  const name=url.pathname.split('/').at(-1);
  if(name==='my_profile_registration')return Response.json({profile_id:actor,display_name:'Funcionário fictício',registration_state:'approved',identity_state:'unconfirmed'});
  if(name==='my_profile_registration_request')return Response.json({request_id:id(9),registration_state:'approved'});
  if(name==='my_company_registration_page')return Response.json({request_ids:[],has_more:false,next_cursor:null});
  if(name==='my_connect_memberships')return page([{company_id:company,name:'Empresa fictícia A',address:'Rua de teste',phone:'0000000000',role:'staff',state:'active',conversation_id:null}]);
  if(url.pathname==='/rest/v1/conversations')return Response.json([{id:conversation,company_id:company,patient_id:id(4)}]);
  if(url.pathname==='/rest/v1/messages')return Response.json([{id:id(5),company_id:company,conversation_id:conversation,sender_id:id(4),sender_role:'patient',sequence:1,accepted_at:'2026-11-12T12:00:00.000000Z',kind:'audio',body:null,important:false}]);
  if(name==='my_connect_staff_employer')return Response.json({state:'active',company_id:company,name:'Empresa fictícia A',company_available:true});
  assert.equal(body.p_company,company);
  if(name==='connect_staff_inbox_recent')return page([{company_id:company,conversation_id:conversation,patient_id:id(4),display_name:'Ana de teste',last_message:{id:id(5),sequence:1,accepted_at:'2026-11-12T12:00:00.000000Z',sender_role:'patient',preview:'Olá, equipe!',truncated:false}}]);
  if(name==='connect_unread_counts')return Response.json({items:[{company_id:company,conversation_id:conversation,unread_count:1}]});
  if(name==='connect_staff_inbox_search')return page([]);
  throw Error('Unexpected fixture endpoint');
 };
 let seq=10;const app=createConnectedMembershipManagement({audioHistory:'placeholder-only',publicConfig:config,fetch:fetcher,createId:()=>id(++seq),now:Date.now,schedule:(fn,ms)=>{const t=setTimeout(fn,ms);return()=>clearTimeout(t);},timeoutMs:1000,textSend:'basic-manual',inboxFeatures:{recent:true,search:true,unread:true}});
 const settle=async()=>{for(let i=0;i<300;i++){if(app.gate.snapshot().ready&&app.members.snapshot().stage==='ready'&&!app.members.snapshot().busy)return;await new Promise(r=>setImmediate(r));}throw Error('Fixture did not settle');};
 try{
  assert(await app.auth.signIn('web-staff@example.invalid','fixture-only-password'));await settle();
  assert(await app.members.loadInbox(company));assert.equal(app.members.snapshot().inbox[0].latestMessage?.preview,'Olá, equipe!');assert.equal(app.members.snapshot().inbox[0].unreadCount,1);
  assert(app.members.selectConversation(conversation));for(let n=0;n<300&&app.recent.snapshot().host?.history.snapshot().status!=='ready';n++)await new Promise(r=>setImmediate(r));
  assert.equal(app.recent.snapshot().host?.history.snapshot().messages[0]?.kind,'audio');assert.equal(app.audioPlaybackEnabled,false);assert(!calls.some(c=>/audio|storage/.test(c.path)));
  const before=calls.length;assert.equal(await app.members.loadInbox(id(99)),false);assert.equal(calls.length,before);
  assert(await app.members.searchInbox('Ana'));assert.deepEqual(app.members.snapshot().inbox,[]);assert.equal(app.members.snapshot().inboxSearchState,'completed');
  assert(calls.some(c=>c.path.endsWith('connect_staff_inbox_search')&&c.body.p_company===company));
  app.suspend();assert.equal(app.members.snapshot().stage,'paused');assert.deepEqual(app.members.snapshot().inbox,[]);assert.equal(app.recent.snapshot().host,null);
  assert.equal(app.messageSeenEnabled,false);assert.equal(app.messageReceiptsEnabled,false);assert.equal(app.audioPlaybackEnabled,false);
 }finally{await app.dispose();}
 assert.equal(app.auth.currentLease(),null);
});
