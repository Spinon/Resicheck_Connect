import test from 'node:test';
import assert from 'node:assert/strict';
import {createMembershipHost,type MembershipLease} from '../src/membership-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
import type {MembershipRpc} from '../../../packages/chat-client/src/membership-directory.ts';
const id=(n:number)=>'a0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const company=(n:number)=>({company_id:id(n),name:'Empresa fictícia '+n,address:'Endereço fictício',phone:'Telefone fictício'});
const page=(items:unknown[]=[],more=false)=>({items,has_more:more,next_cursor:more?(items.at(-1) as {company_id:string}).company_id:null});
type Reply=Awaited<ReturnType<MembershipRpc>>;
const flush=async()=>{for(let i=0;i<60;i++)await Promise.resolve();};
function deferred(){let resolve!:(v:Reply)=>void;return{promise:new Promise<Reply>(r=>{resolve=r;}),resolve:(v:Reply)=>resolve(v)};}
function setup(maxRows=1000){
 const a:AuthView=Object.freeze({status:'authenticated',userId:id(100),companyId:null,companyLoading:false,error:null});
 let handler:((...args:Parameters<MembershipRpc>)=>Promise<Reply>|undefined)=()=>undefined;
 const calls:{query:string|null;signal:AbortSignal}[]=[];
 const rpc:MembershipRpc=async(command,signal)=>{const custom=handler(command,signal);if(command.name==='search_connect_companies')calls.push({query:command.params.p_query,signal});if(custom)return custom;
  if(command.name==='my_connect_memberships')return{data:page([1,2].map(n=>({...company(n),role:n===1?'manager':'staff',state:'active',conversation_id:null}))),error:null};
  if(command.name==='managed_connect_staff')return{data:page([{company_id:id(1),user_id:id(300),display_name:'Funcionária fictícia',state:'active'}]),error:null};
  if(command.name==='connect_staff_inbox')return{data:page([{company_id:id(2),conversation_id:id(400),patient_id:id(500),display_name:'Paciente fictício'}]),error:null};
  return{data:page(),error:null};
 };
 const lease:MembershipLease={userId:id(100),sessionKey:'scope-memory',close:()=>{},membership:rpc};
 const host=createMembershipHost({auth:{snapshot:()=>a,currentLease:()=>lease,subscribe:()=>()=>{},signOut:async()=>{}},gate:{matches:b=>b===lease,subscribe:()=>()=>{}},schedule:()=>()=>{},timeoutMs:1000,maxRows});
 return{host,calls,setHandler:(f:typeof handler)=>{handler=f;},dispose:()=>host.dispose()};
}
test('supersession abort listener C cannot be overwritten by outer search B',async()=>{
 const s=setup();const first=deferred(),latest=deferred();try{await flush();let replacement:Promise<boolean>|null=null;s.setHandler((c,signal)=>{if(c.name!=='search_connect_companies')return undefined;if(c.params.p_query==='Busca A'){signal.addEventListener('abort',()=>{replacement=s.host.search('Busca C');},{once:true});return first.promise;}return latest.promise;});
 const a=s.host.search('Busca A');await flush();const b=s.host.search('Busca B');await flush();assert.equal(s.host.snapshot().query,'Busca C');assert.equal(s.calls.filter(c=>c.query==='Busca B').length,0);assert.equal(await b,false);assert.equal(await a,false);latest.resolve({data:page([company(10)]),error:null});assert(await replacement);assert.equal(s.host.snapshot().query,'Busca C');assert.equal(s.host.snapshot().results[0]?.companyId,id(10));
 }finally{first.resolve({data:page(),error:null});latest.resolve({data:page(),error:null});s.dispose();}
});
test('read success or failure preserves team/inbox while pending then clears the surface and busy atomically',async()=>{
 for(const surface of ['team','inbox'] as const)for(const outcome of ['success','failure'] as const){const s=setup(),held=deferred();try{await flush();assert(await(surface==='team'?s.host.loadTeam(id(1)):s.host.loadInbox(id(2))));const before=s.host.snapshot();s.setHandler(c=>c.name==='search_connect_companies'?held.promise:undefined);const pending=s.host.search('empresa');await flush();assert.equal(s.host.snapshot().managedCompany,before.managedCompany);assert.equal(s.host.snapshot().inboxCompany,before.inboxCompany);assert.equal(s.host.snapshot().staff,before.staff);assert.equal(s.host.snapshot().inbox,before.inbox);let clearedWhileBusy=false;const stop=s.host.subscribe(()=>{const v=s.host.snapshot();if(v.managedCompany===null&&v.inboxCompany===null&&v.busy)clearedWhileBusy=true;});held.resolve(outcome==='success'?{data:page([company(10)]),error:null}:{data:null,error:{code:'P0001'}});assert.equal(await pending,outcome==='success');stop();assert.equal(clearedWhileBusy,false);const v=s.host.snapshot();assert.equal(v.busy,false);assert.equal(v.context,null);assert.equal(v.managedCompany,null);assert.equal(v.staff.length,0);assert.equal(v.staffCursor,null);assert.equal(v.inboxCompany,null);assert.equal(v.inbox.length,0);assert.equal(v.inboxCursor,null);assert.equal(v.searchState,outcome==='success'?'completed':'failed');
 }finally{held.resolve({data:page(),error:null});s.dispose();}}
});
test('capacity during search pagination also clears the current surface only after the read settles',async()=>{
 const s=setup(10),held=deferred();try{await flush();s.setHandler(c=>c.name==='search_connect_companies'?Promise.resolve({data:page(Array.from({length:10},(_,i)=>company(i+10)),true),error:null}):undefined);assert(await s.host.search('empresa'));assert(await s.host.loadTeam(id(1)));s.setHandler(c=>c.name==='search_connect_companies'?held.promise:undefined);const pending=s.host.moreSearch();await flush();assert.equal(s.host.snapshot().managedCompany,id(1));assert.equal(s.host.snapshot().staff.length,1);held.resolve({data:page([company(20)]),error:null});assert.equal(await pending,false);const v=s.host.snapshot();assert.equal(v.managedCompany,null);assert.equal(v.staff.length,0);assert.equal(v.staffCursor,null);assert.equal(v.busy,false);assert.equal(v.searchState,'failed');assert.equal(v.notice,'capacity');assert.equal(v.results.length,10);
 }finally{held.resolve({data:page(),error:null});s.dispose();}
});
test('completion observer can start a new search without old finish clearing its job or projection',async()=>{
 const s=setup(),a=deferred(),b=deferred();try{await flush();assert(await s.host.loadTeam(id(1)));let n=0;s.setHandler(c=>c.name==='search_connect_companies'?(++n===1?a.promise:b.promise):undefined);const first=s.host.search('Busca A');await flush();let next:Promise<boolean>|null=null,armed=true;const stop=s.host.subscribe(()=>{const v=s.host.snapshot();if(armed&&v.searchState==='completed'){armed=false;next=s.host.search('Busca B');}});a.resolve({data:page([company(10)]),error:null});assert(await first);await flush();stop();assert.equal(s.host.snapshot().query,'Busca B');assert.equal(s.host.snapshot().searchState,'loading');assert.equal(s.host.snapshot().busy,true);assert.equal(s.calls.at(-1)?.signal.aborted,false);b.resolve({data:page([company(11)]),error:null});assert(await next);assert.equal(s.host.snapshot().query,'Busca B');assert.equal(s.host.snapshot().results[0]?.companyId,id(11));
 }finally{a.resolve({data:page(),error:null});b.resolve({data:page(),error:null});s.dispose();}
});
