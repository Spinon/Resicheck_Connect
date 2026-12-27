import test from 'node:test';import assert from 'node:assert/strict';
import {createInstallationIdentity} from '../src/installation-identity.ts';
import type {SecureStoreOptions} from '../src/native-session-vault.ts';
const projectRef='abcdefghijklmnopqrst',id='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const encoded=(installationId=id)=>JSON.stringify({version:1,projectRef,installationId});
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return{promise,resolve};}
function fixture(){let value:string|null=null,generations=0,available=true;const calls:{kind:string;key:string;options:SecureStoreOptions}[]=[];
 const hooks={beforeWrite:async()=>{},afterWrite:async()=>{},afterRead:async()=>{}};
 const store={WHEN_UNLOCKED_THIS_DEVICE_ONLY:7,isAvailableAsync:async()=>available,getItemAsync:async(key:string,options:SecureStoreOptions)=>{calls.push({kind:'get',key,options});await hooks.afterRead();return value;},setItemAsync:async(key:string,next:string,options:SecureStoreOptions)=>{calls.push({kind:'set',key,options});await hooks.beforeWrite();value=next;await hooks.afterWrite();},deleteItemAsync:async()=>{throw Error('Unexpected deletion');}};
 const owner=()=>createInstallationIdentity({store,projectRef,createId:()=>{generations++;return id;}});
 return{owner,store,hooks,calls,generations:()=>generations,value:()=>value,set:(v:string|null)=>{value=v;},unavailable:()=>{available=false;}};
}
const tick=async()=>{for(let i=0;i<15;i++)await Promise.resolve();};
test('concurrent consumers share one pending write and identity is exposed only after readback',async()=>{
 const f=fixture(),gate=deferred();f.hooks.beforeWrite=()=>gate.promise;const owner=f.owner(),a=owner.read(),b=owner.read();assert.equal(a,b);await tick();assert.equal(owner.snapshot().state,'loading');assert.equal(f.generations(),1);
 gate.resolve();assert.deepEqual(await a,{status:'ready',installationId:id});assert.deepEqual(await owner.read(),{status:'ready',installationId:id});assert.equal(f.calls.filter(c=>c.kind==='set').length,1);assert.equal(f.calls.filter(c=>c.kind==='get').length,2);
});
test('existing installation is reused without regeneration in a namespace separate from sessions/accounts',async()=>{
 const f=fixture();f.set(encoded(other));const owner=f.owner();assert.deepEqual(await owner.read(),{status:'ready',installationId:other});assert.equal(f.generations(),0);
 for(const c of f.calls){assert.equal(c.key,`resicheck.connect.${projectRef}.installation.v1`);assert.equal(c.options.keychainService,c.key);assert.equal(c.options.keychainAccessible,7);assert.equal(c.options.requireAuthentication,false);}
 assert.deepEqual(Object.keys(JSON.parse(f.value()!)).sort(),['installationId','projectRef','version']);assert.equal(Object.keys(owner).some(k=>/logout|clear|reset|delete/i.test(k)),false);
});
test('corrupt or foreign stored records fail closed without replacing or deleting them',async()=>{
 for(const raw of ['{',JSON.stringify({version:1,projectRef:'zyxwvutsrqponmlkjihg',installationId:id}),JSON.stringify({version:1,projectRef,installationId:id,account:'fictional'}),JSON.stringify({version:1,projectRef,installationId:'not-a-uuid'})]){
  const f=fixture();f.set(raw);const owner=f.owner();assert.deepEqual(await owner.read(),{status:'unavailable'});assert.deepEqual(await owner.read(),{status:'unavailable'});assert.equal(owner.snapshot().state,'blocked');assert.equal(f.generations(),0);assert.equal(f.value(),raw);assert.equal(f.calls.length,1);
 }
});
test('uncertain native write blocks the owner; a later owner after settled IO reads rather than regenerates',async()=>{
 const f=fixture();f.hooks.afterWrite=async()=>{throw Error('Synthetic private storage error');};const owner=f.owner();assert.deepEqual(await owner.read(),{status:'unavailable'});assert.deepEqual(await owner.read(),{status:'unavailable'});assert.equal(f.generations(),1);assert.equal(f.value(),encoded());
 owner.close();f.hooks.afterWrite=async()=>{};assert.deepEqual(await f.owner().read(),{status:'ready',installationId:id});assert.equal(f.generations(),1);assert.equal(f.calls.filter(c=>c.kind==='set').length,1);
});
test('closing during uncancellable write discards completion without racing deletion or replacement',async()=>{
 const f=fixture(),gate=deferred();f.hooks.beforeWrite=()=>gate.promise;const owner=f.owner(),pending=owner.read();await tick();owner.close();assert.deepEqual(await owner.read(),{status:'closed'});gate.resolve();assert.deepEqual(await pending,{status:'closed'});assert.equal(owner.snapshot().state,'closed');assert.equal(f.value(),encoded());
 assert.deepEqual(await f.owner().read(),{status:'ready',installationId:id});assert.equal(f.generations(),1);
});
test('unavailable storage and invalid generator have no plaintext or random in-memory fallback',async()=>{
 const f=fixture();f.unavailable();assert.deepEqual(await f.owner().read(),{status:'unavailable'});assert.equal(f.generations(),0);assert.equal(f.calls.length,0);
 const g=fixture(),owner=createInstallationIdentity({store:g.store,projectRef,createId:()=>other.replace('-4000-','-1000-')});assert.deepEqual(await owner.read(),{status:'unavailable'});assert.equal(g.calls.filter(c=>c.kind==='set').length,0);
});
test('readback mismatch is not published as ready and does not trigger another write',async()=>{
 const f=fixture();f.hooks.afterWrite=async()=>{f.set(encoded(other));};const owner=f.owner();assert.deepEqual(await owner.read(),{status:'unavailable'});assert.deepEqual(await owner.read(),{status:'unavailable'});assert.equal(f.calls.filter(c=>c.kind==='set').length,1);assert.equal(owner.snapshot().state,'blocked');
});
