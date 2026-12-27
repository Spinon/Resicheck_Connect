import test from 'node:test';
import assert from 'node:assert/strict';
import {createMembershipHost,type MembershipLease} from '../src/membership-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
import type {MembershipRpc} from '../../../packages/chat-client/src/membership-directory.ts';
const id=(n:number)=>'80000000-0000-4000-8000-'+String(n).padStart(12,'0');
const co=(n:number)=>({company_id:id(n),name:'Empresa fictícia '+n,address:'Endereço fictício',phone:'Telefone fictício'});
const page=(items:unknown[]=[],more=false)=>({items,has_more:more,next_cursor:more?(items.at(-1) as {company_id:string}).company_id:null});
const flush=async()=>{for(let i=0;i<60;i++)await Promise.resolve();};
function deferred<T>(){let resolve!:(v:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve:(v:T)=>resolve(v)};}
type Reply=Awaited<ReturnType<MembershipRpc>>;
function setup(){
 let a:AuthView=Object.freeze({status:'authenticated',userId:id(100),companyId:null,companyLoading:false,error:null});
 const authListeners=new Set<()=>void>(),gateListeners=new Set<()=>void>();let gateReady=true,gateHook:(()=>void)|null=null;
 const calls:{name:string;signal:AbortSignal}[]=[];let handler:((...args:Parameters<MembershipRpc>)=>Promise<Reply>|undefined)=()=>undefined;
 const rpc:MembershipRpc=async(command,signal)=>{calls.push({name:command.name,signal});const custom=handler(command,signal);if(custom)return custom;
  if(command.name==='my_connect_memberships')return{data:page([1,2,3].map(n=>({...co(n),role:n===1?'manager':n===2?'staff':'patient',state:'active',conversation_id:n===3?id(30):null}))),error:null};
  if(command.name==='link_patient')return{data:id(30),error:null};
  if(['request_staff','revoke_staff','approve_staff','accept_staff_invite'].includes(command.name))return{data:null,error:null};
  return{data:page(),error:null};
 };
 let lease:MembershipLease|null={userId:id(100),sessionKey:'first-memory',close:()=>{},membership:rpc};
 const emit=()=>{for(const f of [...authListeners])f();};
 const auth={snapshot:()=>a,currentLease:()=>lease,subscribe:(f:()=>void)=>{authListeners.add(f);return()=>{authListeners.delete(f);};},signOut:async()=>{lease=null;a=Object.freeze({...a,status:'signed-out',userId:null,companyId:null});emit();}};
 const gate={matches:(bound:MembershipLease)=>{const hook=gateHook;gateHook=null;hook?.();return gateReady&&bound===lease;},subscribe:(f:()=>void)=>{gateListeners.add(f);return()=>{gateListeners.delete(f);};}};
 const host=createMembershipHost({auth,gate,schedule:()=>()=>{},timeoutMs:1000});
 return{host,calls,setHandler:(fn:typeof handler)=>{handler=fn;},swap:()=>{lease={userId:id(101),sessionKey:'second-memory',close:()=>{},membership:rpc};a=Object.freeze({...a,userId:id(101),companyId:null});emit();},setCompany:()=>{a=Object.freeze({...a,companyId:id(2)});emit();},revokeGate:()=>{gateReady=false;for(const f of [...gateListeners])f();},onNextGate:(fn:()=>void)=>{gateHook=fn;},dispose:()=>host.dispose()};
}
test('cancel exact search clears projection, aborts only its signal and ignores late completion',async()=>{
 const s=setup();try{await flush();const held=deferred<Reply>();s.setHandler(c=>c.name==='search_connect_companies'?held.promise:undefined);const pending=s.host.search('antiga');await flush();const cancel=s.host.bindSearchCancellation(s.host.snapshot());assert(cancel);assert.equal(cancel.cancel(),true);assert.equal(cancel.cancel(),false);assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().busy,false);assert.equal(s.host.snapshot().query,'');assert.equal(s.host.snapshot().results.length,0);assert.equal(s.host.snapshot().searchCursor,null);assert(s.calls.find(c=>c.name==='search_connect_companies')?.signal.aborted);
 held.resolve({data:page([co(10)]),error:null});assert.equal(await pending,false);assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().results.length,0);
 }finally{s.dispose();}
});
test('old render and old search intent cannot cancel a superseding search',async()=>{
 const s=setup();try{await flush();const first=deferred<Reply>(),second=deferred<Reply>();let n=0;s.setHandler(c=>c.name==='search_connect_companies'?(++n===1?first.promise:second.promise):undefined);const a=s.host.search('antiga');await flush();const rendered=s.host.snapshot(),cancel=s.host.bindSearchCancellation(rendered);assert(cancel);const b=s.host.search('nova');await flush();assert.equal(s.host.bindSearchCancellation(rendered),null);assert.equal(cancel.cancel(),false);assert.equal(s.calls.filter(c=>c.name==='search_connect_companies')[1]?.signal.aborted,false);second.resolve({data:page([co(11)]),error:null});assert(await b);first.resolve({data:page(),error:null});assert.equal(await a,false);assert.equal(s.host.snapshot().query,'nova');
 }finally{s.dispose();}
});
test('publication before abort preserves a new search started by a synchronous observer',async()=>{
 const s=setup();try{await flush();const old=deferred<Reply>(),next=deferred<Reply>();let count=0;s.setHandler(c=>c.name==='search_connect_companies'?(++count===1?old.promise:next.promise):undefined);const first=s.host.search('primeira');await flush();const cancel=s.host.bindSearchCancellation(s.host.snapshot());assert(cancel);let second:Promise<boolean>|null=null,armed=true;const stop=s.host.subscribe(()=>{if(armed&&s.host.snapshot().searchState==='idle'){armed=false;second=s.host.search('segunda');}});assert.equal(cancel.cancel(),true);await flush();stop();assert.equal(s.host.snapshot().query,'segunda');assert.equal(s.host.snapshot().searchState,'loading');assert.equal(s.calls.filter(c=>c.name==='search_connect_companies')[1]?.signal.aborted,false);next.resolve({data:page([co(12)]),error:null});assert(await second);old.resolve({data:page(),error:null});assert.equal(await first,false);assert.equal(s.host.snapshot().results[0]?.companyId,id(12));
 }finally{s.dispose();}
});
test('abort-listener reentrancy cannot clear or cancel its replacement search',async()=>{
 const s=setup();try{await flush();const old=deferred<Reply>(),next=deferred<Reply>();let count=0,replacement:Promise<boolean>|null=null;s.setHandler((c,signal)=>{if(c.name!=='search_connect_companies')return undefined;if(++count===1){signal.addEventListener('abort',()=>{replacement=s.host.search('após aborto');},{once:true});return old.promise;}return next.promise;});const first=s.host.search('primeira');await flush();const cancel=s.host.bindSearchCancellation(s.host.snapshot());assert(cancel);assert(cancel.cancel());await flush();assert.equal(s.host.snapshot().query,'após aborto');assert.equal(s.host.snapshot().searchState,'loading');assert.equal(s.calls.filter(c=>c.name==='search_connect_companies')[1]?.signal.aborted,false);next.resolve({data:page(),error:null});assert(await replacement);old.resolve({data:page(),error:null});assert.equal(await first,false);
 }finally{s.dispose();}
});
test('lease/account replacement, logout, company change and gate loss retire old cancel intents',async()=>{
 for(const change of ['swap','logout','company','gate','refresh'] as const){const s=setup();try{await flush();const held=deferred<Reply>();s.setHandler(c=>c.name==='search_connect_companies'?held.promise:undefined);const pending=s.host.search('retida');await flush();const cancel=s.host.bindSearchCancellation(s.host.snapshot());assert(cancel);
 if(change==='swap')s.swap();else if(change==='logout')await s.host.signOut();else if(change==='company')s.setCompany();else if(change==='gate')s.revokeGate();else{s.host.suspend();s.host.resume();}await flush();assert.equal(cancel.cancel(),false,change);held.resolve({data:page(),error:null});await pending;
 }finally{s.dispose();}}
});
test('gate callback that replaces the account is rechecked before cancel can mutate any job',async()=>{
 const s=setup();try{await flush();const held=deferred<Reply>();s.setHandler(c=>c.name==='search_connect_companies'?held.promise:undefined);const pending=s.host.search('antiga');await flush();const cancel=s.host.bindSearchCancellation(s.host.snapshot());assert(cancel);s.onNextGate(s.swap);assert.equal(cancel.cancel(),false);await flush();assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().query,'');held.resolve({data:page(),error:null});assert.equal(await pending,false);
 }finally{s.dispose();}
});
test('membership/team/inbox reads and writes never expose search-cancel capability',async()=>{
 for(const operation of ['reload','team','inbox','write'] as const){const s=setup();try{await flush();const held=deferred<Reply>();const name=operation==='reload'?'my_connect_memberships':operation==='team'?'managed_connect_staff':operation==='inbox'?'connect_staff_inbox':'link_patient';s.setHandler(c=>c.name===name?held.promise:undefined);const pending=operation==='reload'?s.host.reload():operation==='team'?s.host.loadTeam(id(1)):operation==='inbox'?s.host.loadInbox(id(2)):s.host.linkPatientFromEntry(id(3));await flush();assert.equal(s.host.bindSearchCancellation(s.host.snapshot()),null,operation);assert.equal(s.calls.filter(c=>c.name===name).at(-1)?.signal.aborted,false);held.resolve({data:operation==='write'?id(30):page(),error:null});await pending;
 }finally{s.dispose();}}
});
test('canceling search pagination clears old rows/cursor and requires a new explicit search',async()=>{
 const s=setup();try{await flush();assert.equal(s.host.bindSearchCancellation(s.host.snapshot()),null);s.setHandler(c=>c.name==='search_connect_companies'?Promise.resolve({data:page(Array.from({length:10},(_,i)=>co(i+10)),true),error:null}):undefined);assert(await s.host.search('página'));assert.equal(s.host.snapshot().results.length,10);assert(s.host.snapshot().searchCursor);
 const held=deferred<Reply>();s.setHandler(c=>c.name==='search_connect_companies'?held.promise:undefined);const pending=s.host.moreSearch();await flush();const cancel=s.host.bindSearchCancellation(s.host.snapshot());assert(cancel);assert.deepEqual(Object.keys(cancel),['cancel']);assert(cancel.cancel());assert.equal(s.host.snapshot().results.length,0);assert.equal(s.host.snapshot().searchCursor,null);assert.equal(s.host.snapshot().query,'');assert.equal(s.host.snapshot().searchState,'idle');held.resolve({data:page([co(20)]),error:null});assert.equal(await pending,false);assert.equal(s.host.snapshot().results.length,0);assert.equal(await s.host.moreSearch(),false);
 }finally{s.dispose();}
});
test('cancellation during initial loading or query publication dispatches no canceled read and never resurrects its query',async()=>{
 for(const phase of ['initial','query'] as const){const s=setup();try{await flush();let armed=true;const stop=s.host.subscribe(()=>{const v=s.host.snapshot();if(armed&&v.searchState==='loading'&&(phase==='initial'||v.query==='cancelada')){armed=false;const intent=s.host.bindSearchCancellation(v);assert(intent);assert(intent.cancel());}});assert.equal(await s.host.search('cancelada'),false);stop();assert.equal(s.calls.filter(c=>c.name==='search_connect_companies').length,0);assert.equal(s.host.snapshot().query,'');assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().busy,false);
 }finally{s.dispose();}}
});
test('cancel during first loading publication followed by a reentrant B search cannot be overwritten or canceled by A',async()=>{
 const s=setup();try{await flush();const held=deferred<Reply>();s.setHandler(c=>c.name==='search_connect_companies'?held.promise:undefined);let armed=true,replacement:Promise<boolean>|null=null;const stop=s.host.subscribe(()=>{const v=s.host.snapshot();if(armed&&v.searchState==='loading'){armed=false;const intent=s.host.bindSearchCancellation(v);assert(intent);assert(intent.cancel());replacement=s.host.search('busca B');}});assert.equal(await s.host.search('busca A'),false);await flush();stop();assert.equal(s.calls.filter(c=>c.name==='search_connect_companies').length,1);assert.equal(s.host.snapshot().query,'busca B');assert.equal(s.host.snapshot().searchState,'loading');assert.equal(s.calls.filter(c=>c.name==='search_connect_companies')[0]?.signal.aborted,false);held.resolve({data:page([co(40)]),error:null});assert(await replacement);assert.equal(s.host.snapshot().query,'busca B');assert.equal(s.host.snapshot().results[0]?.companyId,id(40));
 }finally{s.dispose();}
});
