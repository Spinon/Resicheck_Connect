import test from 'node:test';
import assert from 'node:assert/strict';
import {createMembershipHost,type MembershipLease} from '../src/membership-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
import type {MembershipRpc} from '../../../packages/chat-client/src/membership-directory.ts';
const id=(n:number)=>'70000000-0000-4000-8000-'+String(n).padStart(12,'0');
const company=(n:number)=>({company_id:id(n),name:'Empresa fictícia '+n,address:'Endereço fictício',phone:'Telefone fictício'});
const page=(items:unknown[],more=false)=>({items,has_more:more,next_cursor:more?(items.at(-1) as {company_id:string}).company_id:null});
const flush=async()=>{for(let i=0;i<50;i++)await Promise.resolve();};
function deferred<T>(){let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve:(v:T)=>resolve(v)};}
function setup(maxRows=1000){
 let state:AuthView=Object.freeze({status:'authenticated',userId:id(100),companyId:null,companyLoading:false,error:null});
 const listeners=new Set<()=>void>();let searchCalls=0;
 let respond:MembershipRpc=async()=>({data:page([]),error:null});
 const rpc:MembershipRpc=async(command,signal)=>{
  if(command.name==='my_connect_memberships')return{data:page([1,2].map(n=>({...company(n),role:'patient',state:'active',conversation_id:id(n+200)}))),error:null};
  if(command.name==='search_connect_companies'){searchCalls++;return respond(command,signal);}
  if(command.name==='link_patient')return{data:id(201),error:null};
  return{data:null,error:null};
 };
 let lease:MembershipLease|null={userId:id(100),sessionKey:'memory-first',close:()=>{},membership:rpc};
 const emit=()=>{for(const f of [...listeners])f();};
 const auth={snapshot:()=>state,currentLease:()=>lease,subscribe:(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};},signOut:async()=>{lease=null;state=Object.freeze({...state,status:'signed-out',userId:null,companyId:null});emit();}};
 const host=createMembershipHost({auth,gate:{matches:bound=>bound===lease,subscribe:()=>()=>{}},schedule:()=>()=>{},timeoutMs:1000,maxRows});
 return{host,setReply:(fn:MembershipRpc)=>{respond=fn;},calls:()=>searchCalls,swap:()=>{lease={userId:id(101),sessionKey:'memory-second',close:()=>{},membership:rpc};state=Object.freeze({...state,userId:id(101)});emit();},dispose:()=>host.dispose()};
}
test('initial state is idle; only a valid completed empty read becomes completed',async()=>{
 const s=setup();try{await flush();assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().results.length,0);
 const held=deferred<Awaited<ReturnType<MembershipRpc>>>();s.setReply(()=>held.promise);const pending=s.host.search('sem correspondência');await flush();
 assert.equal(s.host.snapshot().searchState,'loading');assert.equal(s.host.snapshot().busy,true);
 held.resolve({data:page([]),error:null});assert.equal(await pending,true);assert.equal(s.host.snapshot().searchState,'completed');assert.equal(s.host.snapshot().busy,false);assert.equal(s.host.snapshot().searchCursor,null);
 }finally{s.dispose();}
});
test('invalid input and failed read never claim a completed empty result',async()=>{
 const s=setup();try{await flush();assert.equal(await s.host.search('a'),false);assert.equal(s.calls(),0);assert.equal(s.host.snapshot().searchState,'failed');assert.equal(s.host.snapshot().notice,'invalid-query');
 s.setReply(async()=>({data:null,error:{code:'P0001'}}));assert.equal(await s.host.search('válida'),false);assert.equal(s.host.snapshot().searchState,'failed');assert.equal(s.host.snapshot().notice,'unavailable');
 }finally{s.dispose();}
});
test('pagination loading, failure and capacity are explicit and never a false zero',async()=>{
 const s=setup(10);try{await flush();s.setReply(async()=>({data:page(Array.from({length:10},(_,i)=>company(i+10)),true),error:null}));assert(await s.host.search('empresa'));assert.equal(s.host.snapshot().searchState,'completed');assert.equal(s.host.snapshot().results.length,10);
 const held=deferred<Awaited<ReturnType<MembershipRpc>>>();s.setReply(()=>held.promise);const more=s.host.moreSearch();await flush();assert.equal(s.host.snapshot().searchState,'loading');assert.equal(s.host.snapshot().results.length,10);held.resolve({data:page([company(20)]),error:null});assert.equal(await more,false);assert.equal(s.host.snapshot().searchState,'failed');assert.equal(s.host.snapshot().notice,'capacity');assert.equal(s.host.snapshot().results.length,10);
 s.setReply(async()=>({data:null,error:{code:'P0001'}}));assert.equal(await s.host.moreSearch(),false);assert.equal(s.host.snapshot().searchState,'failed');assert.equal(s.host.snapshot().notice,'unavailable');
 }finally{s.dispose();}
});
test('superseded late empty response cannot replace the newer populated search',async()=>{
 const s=setup();try{await flush();const held=deferred<Awaited<ReturnType<MembershipRpc>>>();s.setReply(()=>held.promise);const old=s.host.search('antiga');await flush();s.setReply(async()=>({data:page([company(30)]),error:null}));assert(await s.host.search('nova'));held.resolve({data:page([]),error:null});assert.equal(await old,false);assert.equal(s.host.snapshot().query,'nova');assert.equal(s.host.snapshot().searchState,'completed');assert.equal(s.host.snapshot().results[0]?.companyId,id(30));
 }finally{s.dispose();}
});
test('explicit company context selection retires the empty-search presentation',async()=>{
 const s=setup();try{await flush();assert(await s.host.search('ausente'));assert.equal(s.host.snapshot().searchState,'completed');assert(s.host.selectPatient(id(1)));assert.equal(s.host.snapshot().searchState,'idle');assert(s.host.selectPatient(id(2)));assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().context?.companyId,id(2));
 }finally{s.dispose();}
});
test('account replacement and logout discard held search completion and old query',async()=>{
 const s=setup();try{await flush();const a=deferred<Awaited<ReturnType<MembershipRpc>>>();s.setReply(()=>a.promise);const old=s.host.search('conta antiga');await flush();s.swap();await flush();a.resolve({data:page([]),error:null});assert.equal(await old,false);assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().query,'');
 const b=deferred<Awaited<ReturnType<MembershipRpc>>>();s.setReply(()=>b.promise);const pending=s.host.search('antes de sair');await flush();await s.host.signOut();b.resolve({data:page([]),error:null});assert.equal(await pending,false);assert.equal(s.host.snapshot().stage,'signed-out');assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().query,'');
 }finally{s.dispose();}
});
test('explicit membership mutation retires a completed empty search without fabricating new results',async()=>{
 const s=setup();try{await flush();assert(await s.host.search('ausente'));assert.equal(s.host.snapshot().searchState,'completed');assert(await s.host.linkPatientFromEntry(id(1)));assert.equal(s.host.snapshot().searchState,'idle');assert.equal(s.host.snapshot().results.length,0);assert.equal(s.host.snapshot().notice,'updated');
 }finally{s.dispose();}
});
