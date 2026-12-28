import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeSessionVault, type StoredRefresh, type SecureStoreOptions } from '../src/native-session-vault.ts';
const projectRef='ibdlvlwdzmsrbqadrudb',a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const data=(userId=a):StoredRefresh=>({userId,refreshToken:'synthetic-refresh-'+userId.slice(-1)});
function deferred<T>(){let resolve!:(v:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve:(v:T)=>resolve(v)};}
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function setup(maxQueued=16){let value:string|null=null;const calls:{operation:string;key:string;options:SecureStoreOptions;value?:string}[]=[];
  const port={WHEN_UNLOCKED_THIS_DEVICE_ONLY:7,isAvailableAsync:async()=>true,
    getItemAsync:async(key:string,options:SecureStoreOptions)=>{calls.push({operation:'get',key,options});return value;},
    setItemAsync:async(key:string,next:string,options:SecureStoreOptions)=>{calls.push({operation:'set',key,options,value:next});value=next;},
    deleteItemAsync:async(key:string,options:SecureStoreOptions)=>{calls.push({operation:'delete',key,options});value=null;}};
  const vault=createNativeSessionVault({store:port,projectRef,maxQueued});
  return{port,vault,calls,get:()=>value,set:(v:string|null)=>{value=v;}};
}

test('fixed project namespace and options store only refresh credential projection; public status has no secret',async()=>{
  const s=setup(),h=s.vault.begin();assert.deepEqual(await h.save({...data(),accessToken:'synthetic-not-stored',password:'synthetic-not-stored'} as StoredRefresh),{status:'saved'});
  assert.deepEqual(JSON.parse(s.get()!),{version:1,projectRef,...data()});assert.deepEqual(await h.read(),{status:'loaded',value:data()});
  for(const call of s.calls){assert.equal(call.key,`resicheck.connect.${projectRef}.session.v1`);assert.deepEqual(call.options,{keychainService:call.key,keychainAccessible:7,requireAuthentication:false});assert(Object.isFrozen(call.options));}
  assert(!JSON.stringify(s.vault.snapshot()).includes('refresh'));assert(Object.isFrozen(s.vault.snapshot()));
});

test('in-flight old write is followed by verified clear then new-account write, never overwriting new credentials',async()=>{
  const s=setup(),gate=deferred<void>(),original=s.port.setItemAsync;let sets=0;
  s.port.setItemAsync=async(...args)=>{if(++sets===1)await gate.promise;return original(...args);};
  const old=s.vault.begin(),first=old.save(data());await flush();const cleared=s.vault.clear(),next=s.vault.begin(),second=next.save(data(b));await flush();assert.equal(s.calls.length,0);
  gate.resolve();assert.deepEqual(await first,{status:'discarded'});assert.deepEqual(await cleared,{status:'empty'});assert.deepEqual(await second,{status:'saved'});
  assert.deepEqual(s.calls.map(x=>x.operation),['set','delete','get','set']);assert.equal(JSON.parse(s.get()!).userId,b);assert.deepEqual(await old.save(data()),{status:'discarded'});
});

test('queued stale reads and writes are discarded before touching the native port',async()=>{
  const s=setup(),old=s.vault.begin(),read=old.read(),save=old.save(data());s.vault.begin();
  assert.deepEqual(await read,{status:'discarded'});assert.deepEqual(await save,{status:'discarded'});assert.equal(s.calls.length,0);
});

test('repeated pending clears coalesce while invalidating a queued new write; clear bypasses capacity safely',async()=>{
  const s=setup(1),gate=deferred<void>(),original=s.port.setItemAsync;s.port.setItemAsync=async(...args)=>{await gate.promise;return original(...args);};
  const old=s.vault.begin(),writing=old.save(data());await flush();assert.deepEqual(await old.read(),{status:'busy'});
  const first=s.vault.clear(),h=s.vault.begin(),queued=h.save(data(b)),second=s.vault.clear();assert.equal(first,second);assert.equal(s.vault.snapshot().state,'clearing');
  gate.resolve();await writing;assert.deepEqual(await first,{status:'empty'});assert(['busy','discarded'].includes((await queued).status));assert.equal(s.get(),null);
});

test('native failures latch a fixed blocked state until a successful clear repair',async()=>{
  const s=setup(),original=s.port.deleteItemAsync;s.port.deleteItemAsync=async()=>{throw Error('synthetic-private');};
  assert.deepEqual(await s.vault.clear(),{status:'unavailable'});assert.equal(s.vault.snapshot().state,'blocked');assert.deepEqual(await s.vault.begin().save(data()),{status:'unavailable'});
  s.port.deleteItemAsync=original;assert.deepEqual(await s.vault.clear(),{status:'empty'});assert.equal(s.vault.snapshot().state,'idle');assert.deepEqual(await s.vault.begin().save(data(b)),{status:'saved'});assert(!JSON.stringify(s.vault.snapshot()).includes('synthetic-private'));
});

test('deletion acknowledgement with a nonempty readback never claims durable logout',async()=>{
  const s=setup();await s.vault.begin().save(data());s.port.deleteItemAsync=async()=>{};
  assert.deepEqual(await s.vault.clear(),{status:'unavailable'});assert.equal(s.vault.snapshot().state,'blocked');assert.notEqual(s.get(),null);
});

test('stalled native mutation keeps clear pending and prevents a second write from racing it',async()=>{
  const s=setup(),gate=deferred<void>(),original=s.port.setItemAsync;let started=0;
  s.port.setItemAsync=async(...args)=>{started++;if(started===1)await gate.promise;return original(...args);};
  const first=s.vault.begin().save(data());await flush();let completed=false;const clear=s.vault.clear().then(x=>{completed=true;return x;});const second=s.vault.begin().save(data(b));await flush();
  assert.equal(started,1);assert.equal(completed,false);assert.equal(s.vault.snapshot().state,'clearing');gate.resolve();await first;await clear;await second;assert.equal(JSON.parse(s.get()!).userId,b);
});

test('malformed, foreign or future envelopes fail closed without exporting native content',async()=>{
  for(const value of ['bad',JSON.stringify({version:2,projectRef,...data()}),JSON.stringify({version:1,projectRef:'foreign',...data()}),JSON.stringify({version:1,projectRef,...data(),accessToken:'synthetic-private'})]){
    const s=setup();s.set(value);assert.deepEqual(await s.vault.begin().read(),{status:'unavailable'});assert.equal(s.vault.snapshot().state,'blocked');assert.equal(s.get(),value);
  }
});

test('unavailable secure storage never falls back to another store',async()=>{
  const s=setup();s.port.isAvailableAsync=async()=>false;const h=s.vault.begin();assert.deepEqual(await h.save(data()),{status:'unavailable'});assert.deepEqual(await h.read(),{status:'unavailable'});assert.deepEqual(await s.vault.clear(),{status:'unavailable'});assert.equal(s.calls.length,0);
});

test('captures the exact opaque refresh value before waiting and does not trim or retain extra properties',async()=>{
  const s=setup(),h=s.vault.begin(),input={userId:a,refreshToken:'opaque+/=synthetic'};const saving=h.save(input);input.refreshToken='changed';
  assert.deepEqual(await saving,{status:'saved'});const result=await h.read();assert.equal(result.status,'loaded');if(result.status==='loaded'){assert.equal(result.value.refreshToken,'opaque+/=synthetic');assert(Object.isFrozen(result.value));}
});
