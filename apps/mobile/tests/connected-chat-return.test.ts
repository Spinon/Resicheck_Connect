import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnectedNavigation,leaveConnectedConversation} from '../src/connected-navigation.ts';
const A='a2380000-0000-4000-8000-000000000001',B='a2380000-0000-4000-8000-000000000002';
const flush=()=>new Promise<void>(r=>setImmediate(r));
function deferred(){let resolve!:(value:boolean)=>void,reject!:(value:Error)=>void;const promise=new Promise<boolean>((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
function setup(){let lease:object|null={},status='authenticated';const listeners=new Set<()=>void>();const auth={snapshot:()=>({status}),currentLease:()=>lease,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};}};const navigation=createConnectedNavigation(auth);assert(navigation.company('inbox',A));return{navigation,change:(next:string,owner:object|null)=>{status=next;lease=owner;for(const fn of [...listeners])fn();},close:()=>navigation.dispose()};}

test('staff Back retires synchronously and restores only the same company after successful reload',async()=>{
 const f=setup(),gate=deferred(),loads:string[]=[];let retired=0;try{
  const restored:unknown[]=[];const route=f.navigation.snapshot();assert(leaveConnectedConversation(f.navigation,()=>{retired++;return gate.promise;},async(co,query,onlyUnread)=>{loads.push(co);restored.push({co,query,onlyUnread});return true;},'Synthetic',true));
  assert.equal(retired,1);assert.equal(f.navigation.snapshot(),route);assert.deepEqual(loads,[]);await flush();assert.deepEqual(loads,[]);
  gate.resolve(true);await flush();assert.deepEqual(loads,[A]);assert.deepEqual(restored,[{co:A,query:'Synthetic',onlyUnread:true}]);assert.equal(f.navigation.snapshot(),route);
 }finally{gate.resolve(false);f.close();}
});

test('a failed or rejected membership reload cannot restore a client list',async()=>{
 for(const rejected of [false,true]){const f=setup(),gate=deferred();let loads=0;try{
  assert(leaveConnectedConversation(f.navigation,()=>gate.promise,async()=>{loads++;return true;}));
  if(rejected)gate.reject(Error('Synthetic reload failure'));else gate.resolve(false);await flush();
  assert.equal(loads,0);assert.equal(f.navigation.snapshot().screen,'company');assert.equal(f.navigation.snapshot().companyId,A);
 }finally{gate.resolve(false);f.close();}}
});

test('a held Back reload cannot restore after logout, replacement, another tab/company or A-B-A navigation',async()=>{
 for(const mode of ['logout','replacement','tab','company','aba','dispose'] as const){const f=setup(),gate=deferred();let loads=0;try{
  assert(leaveConnectedConversation(f.navigation,()=>gate.promise,async()=>{loads++;return true;}));
  if(mode==='logout')f.change('signed-out',null);else if(mode==='replacement')f.change('authenticated',{});
  else if(mode==='tab')assert(f.navigation.go('settings'));else if(mode==='company')assert(f.navigation.company('inbox',B));
  else if(mode==='aba'){assert(f.navigation.go('conversations'));assert(f.navigation.company('inbox',A));}else f.close();
  const after=f.navigation.snapshot();gate.resolve(true);await flush();assert.equal(loads,0,mode);assert.equal(f.navigation.snapshot(),after);
 }finally{gate.resolve(false);f.close();}}
});

test('client Back preserves the company or Conversations route and never invokes the staff inbox loader',async()=>{
 for(const screen of ['company','conversations'] as const){const f=setup();let backs=0,loads=0;try{
  assert(screen==='company'?f.navigation.company('company',A):f.navigation.go('conversations'));const route=f.navigation.snapshot();
  assert(leaveConnectedConversation(f.navigation,()=>{backs++;return Promise.resolve(true);},async()=>{loads++;return true;}));await flush();
  assert.equal(backs,1);assert.equal(loads,0);assert.equal(f.navigation.snapshot(),route);
 }finally{f.close();}}
});

test('synchronous ownership replacement during Back prevents an already resolved reload from opening a list',async()=>{
 const f=setup();let loads=0;try{
  assert(leaveConnectedConversation(f.navigation,()=>{f.change('authenticated',{});return Promise.resolve(true);},async()=>{loads++;return true;}));await flush();
  assert.equal(loads,0);assert.equal(f.navigation.snapshot().screen,'companies');assert.equal(f.navigation.snapshot().companyId,null);
 }finally{f.close();}
});

test('a refused inbox refresh settles without reopening chat or propagating private diagnostics',async()=>{
 const f=setup();let loads=0;try{
  const route=f.navigation.snapshot();assert(leaveConnectedConversation(f.navigation,()=>Promise.resolve(true),async()=>{loads++;throw Error('Synthetic private diagnostic');}));await flush();await flush();
  assert.equal(loads,1);assert.equal(f.navigation.snapshot().screen,'company');assert.equal(f.navigation.snapshot().companyId,route.companyId);
 }finally{f.close();}
});


test('a failed client-list read returns to its same company parent without leaving an empty inbox',async()=>{
 const f=setup();try{
  assert(leaveConnectedConversation(f.navigation,()=>Promise.resolve(true),async()=>false));await flush();
  assert.equal(f.navigation.snapshot().screen,'company');assert.equal(f.navigation.snapshot().companyId,A);
 }finally{f.close();}
});

test('a late client-list refusal cannot replace newer navigation or another account',async()=>{
 for(const mode of ['tab','company','account']as const){const f=setup(),gate=deferred();let loads=0;try{
  assert(leaveConnectedConversation(f.navigation,()=>Promise.resolve(true),async()=>{loads++;return gate.promise;}));await flush();assert.equal(loads,1);
  if(mode==='tab')assert(f.navigation.go('settings'));else if(mode==='company')assert(f.navigation.company('company',B));else f.change('authenticated',{});
  const latest=f.navigation.snapshot();gate.resolve(false);await flush();assert.equal(f.navigation.snapshot(),latest);
 }finally{gate.resolve(false);f.close();}}
});
