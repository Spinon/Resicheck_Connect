import test from 'node:test';import assert from 'node:assert/strict';
import {createPersistentAuthProvider,secureSessionRecord,type SecureSessionRecord,type SecureSessionStore} from '../src/persistent-auth-provider.ts';
import type {AuthSession} from '../src/auth-controller.ts';
import type {createSupabaseAuthProvider} from '../src/supabase-auth-provider.ts';
const a='a1000000-0000-4000-8000-000000000001',b='a1000000-0000-4000-8000-000000000002';
const signal=()=>new AbortController().signal,credentials={email:'fixture@example.invalid',password:'fixture-password'};
const fresh=(user=a,n=1):AuthSession=>({userId:user,accessToken:'fixture.access.'+n,refreshToken:'fixture-refresh-'+n,expiresAt:61000});
const stored=(user=a,n=1):SecureSessionRecord=>({schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',userId:user,refreshToken:'fixture-refresh-'+n});
const deferred=<T>()=>{let resolve!:(value:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};};
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function memory(initial:SecureSessionRecord|null=null){
 let epoch=0,record=initial,fail=false,holdSave:ReturnType<typeof deferred<void>>|null=null;
 const calls:{kind:string;epoch:number;record?:SecureSessionRecord}[]=[];
 const store:SecureSessionStore={
  claim:async()=>{if(fail)throw Error('Private native failure');calls.push({kind:'claim',epoch:++epoch});return{epoch,record};},
  save:async(e,value)=>{calls.push({kind:'save',epoch:e,record:value});if(holdSave){const held=holdSave;holdSave=null;await held.promise;}if(fail)throw Error('Private native failure');if(e!==epoch)return false;record={...value};return true;},
  clear:async e=>{calls.push({kind:'clear',epoch:e});if(fail)throw Error('Private native failure');if(e!==epoch)return false;record=null;epoch++;return true;},
 };
 return{store,calls,read:()=>record,fail(){fail=true;},holdSave(){holdSave=deferred<void>();return holdSave;}};
}
function base(user=a){
 let next=1,hold:ReturnType<typeof deferred<AuthSession>>|null=null,fail=false;const calls:{kind:string;token?:string}[]=[];
 const provider={passwordReset:{} as ReturnType<typeof createSupabaseAuthProvider>['passwordReset'],signIn:async()=>{calls.push({kind:'signIn'});if(hold){const result=hold;hold=null;return result.promise;}return fresh(user,next++);},refresh:async(token:string)=>{calls.push({kind:'refresh',token});if(hold){const result=hold;hold=null;return result.promise;}if(fail)throw Error('Private network failure');return fresh(user,++next);},revoke:async()=>{calls.push({kind:'revoke'});return true;},signUp:async()=>({status:'submitted' as const}),dispose:()=>{calls.push({kind:'dispose'});}};
 return{provider:provider as ReturnType<typeof createSupabaseAuthProvider>,calls,hold(){hold=deferred<AuthSession>();return hold;},fail(){fail=true;}};
}
const own=(m:ReturnType<typeof memory>,p=base())=>({p,wrapped:createPersistentAuthProvider({base:p.provider,store:m.store,now:()=>1000})});

test('record accepts exactly minimal Connect fields and rejects credentials, wrong project, subject and unsafe token bytes',()=>{
 const raw={...stored()},copy=secureSessionRecord(raw);raw.refreshToken='changed';assert.equal(copy.refreshToken,stored().refreshToken);assert(Object.isFrozen(copy));
 for(const value of [null,[],{...stored(),email:'private'},{...stored(),accessToken:'private'},{...stored(),schemaVersion:2},{...stored(),projectRef:'abcdefghijklmnopqrst'},{...stored(),userId:a.toUpperCase()},...['','sb_secret_x','header.payload.signature','has space','has\nnewline','bad\ud800','bad\udc00','é'.repeat(4097)].map(refreshToken=>({...stored(),refreshToken}))])assert.throws(()=>secureSessionRecord(value),{code:'auth_unavailable'});
});

test('signIn clears previous record before network, saves only minimal fresh data and dispose preserves it without revoke',async()=>{
 const m=memory(stored(b)),o=own(m);const result=await o.wrapped.signIn(credentials,signal());assert.equal(result.userId,a);assert.deepEqual(m.calls.map(call=>call.kind),['claim','clear','claim','save']);assert.deepEqual(m.read(),stored());assert.equal(m.calls.at(-1)?.epoch,3);
 assert(!JSON.stringify(m.calls).includes(credentials.password));assert(!JSON.stringify(m.calls).includes('accessToken'));o.wrapped.dispose();assert.deepEqual(m.read(),stored());assert.equal(o.p.calls.filter(call=>call.kind==='revoke').length,0);
});

test('fresh install returns null without refresh, while a recreated owner refreshes same subject and commits rotation',async()=>{
 const empty=memory(),first=own(empty);assert.equal(await first.wrapped.restore(signal()),null);assert.equal(first.p.calls.length,0);first.wrapped.dispose();
 const m=memory(stored()),o=own(m);const restored=await o.wrapped.restore(signal());assert.equal(restored?.userId,a);assert.deepEqual(o.p.calls,[{kind:'refresh',token:'fixture-refresh-1'}]);assert.equal(m.read()?.refreshToken,'fixture-refresh-2');o.wrapped.dispose();
 const next=own(m);assert.equal((await next.wrapped.restore(signal()))?.userId,a);assert.equal(next.p.calls[0]?.token,'fixture-refresh-2');next.wrapped.dispose();
});

test('restore subject mismatch and transient refresh failure cannot replace or erase the stored record',async()=>{
 const m=memory(stored()),foreign=own(m,base(b));await assert.rejects(foreign.wrapped.restore(signal()),{code:'auth_unavailable'});assert.deepEqual(m.read(),stored());assert.equal(m.calls.filter(call=>call.kind==='save'||call.kind==='clear').length,0);foreign.wrapped.dispose();
 const unavailable=own(m);unavailable.p.fail();await assert.rejects(unavailable.wrapped.restore(signal()),{code:'auth_unavailable'});assert.deepEqual(m.read(),stored());unavailable.wrapped.dispose();
});

test('refresh rotates only the owned record and rejects a stale caller token before network',async()=>{
 const m=memory(),o=own(m);const first=await o.wrapped.signIn(credentials,signal());const next=await o.wrapped.refresh(first.refreshToken,signal());assert.equal(m.read()?.refreshToken,next.refreshToken);const calls=o.p.calls.length;await assert.rejects(o.wrapped.refresh(first.refreshToken,signal()));assert.equal(o.p.calls.length,calls);o.wrapped.dispose();
});

test('expiry recovery refreshes only this owner record without claiming a newer account globally',async()=>{
 const m=memory(),o=own(m);await o.wrapped.signIn(credentials,signal());const claims=m.calls.filter(call=>call.kind==='claim').length;
 assert.equal((await o.wrapped.restore(signal()))?.userId,a);assert.equal(m.calls.filter(call=>call.kind==='claim').length,claims);
 const newer=own(m,base(b));await newer.wrapped.signIn(credentials,signal());await assert.rejects(o.wrapped.restore(signal()),{code:'auth_unavailable'});assert.equal(m.read()?.userId,b);o.wrapped.dispose();newer.wrapped.dispose();
});

test('late save and old explicit forget lose CAS without overwriting or deleting a newer account',async()=>{
 const m=memory(),old=own(m),held=m.holdSave(),pending=assert.rejects(old.wrapped.signIn(credentials,signal()));await tick();assert.equal(m.calls.at(-1)?.kind,'save');
 const newer=own(m,base(b));await newer.wrapped.signIn(credentials,signal());assert.equal(m.read()?.userId,b);held.resolve();await pending;assert.equal(m.read()?.userId,b);
 assert.equal(await old.wrapped.forget(signal()),false);assert.equal(m.read()?.userId,b);old.wrapped.dispose();newer.wrapped.dispose();
});

test('forget cancels pending restore even without a RAM session, clears its owner and prevents late persistence',async()=>{
 const m=memory(stored()),o=own(m),held=o.p.hold(),restoring=assert.rejects(o.wrapped.restore(signal()));await tick();assert.equal(await o.wrapped.forget(signal()),true);await restoring;assert.equal(m.read(),null);held.resolve(fresh());await tick();assert.equal(m.read(),null);assert.equal(m.calls.filter(call=>call.kind==='save').length,0);assert.equal(await o.wrapped.restore(signal()),null);o.wrapped.dispose();
});

test('dispose during an ignored-abort refresh preserves prior ciphertext and rejects late completion without writes/revoke',async()=>{
 const m=memory(stored()),o=own(m),held=o.p.hold(),pending=assert.rejects(o.wrapped.restore(signal()));await tick();o.wrapped.dispose();await pending;held.resolve(fresh(a,9));await tick();assert.deepEqual(m.read(),stored());assert.equal(m.calls.filter(call=>call.kind!=='claim').length,0);assert.equal(o.p.calls.filter(call=>call.kind==='revoke').length,0);
});

test('storage failure is generic, cannot admit a successful signIn and does not suppress separately captured revoke',async()=>{
 const m=memory(),o=own(m);await o.wrapped.signIn(credentials,signal());m.fail();await assert.rejects(o.wrapped.forget(signal()),{code:'auth_unavailable'});assert.equal(await o.wrapped.revoke(fresh(),signal()),true);assert(o.p.calls.some(call=>call.kind==='revoke'));o.wrapped.dispose();
 const down=memory();down.fail();const no=own(down);await assert.rejects(no.wrapped.signIn(credentials,signal()),{code:'auth_unavailable'});assert.equal(no.p.calls.length,0);no.wrapped.dispose();
});

test('caller cancellation while a claim ignores abort keeps admission bounded and schedules no saves',async()=>{
 const held=deferred<{epoch:number;record:null}>();let claims=0;const o=createPersistentAuthProvider({base:base().provider,store:{claim:()=>{claims++;return held.promise;},save:async()=>{throw Error('Unexpected save');},clear:async()=>{throw Error('Unexpected clear');}},now:()=>1000});
 const attempts=[assert.rejects(o.restore(signal()))];await tick();
 // Concurrent restore joins the owner operation instead of starting a claim.
 const joined=o.restore(signal());void joined.catch(()=>{});const pending:Promise<unknown>[]=[];for(let i=0;i<3;i++){pending.push(assert.rejects(o.signIn(credentials,signal())));await tick();}await assert.rejects(o.signIn(credentials,signal()));assert.equal(claims,4);o.dispose();held.resolve({epoch:1,record:null});await Promise.all([...attempts,...pending]);
});
