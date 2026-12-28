import test from 'node:test';import assert from 'node:assert/strict';
import {createAuthController,type AuthSession,type AccessLease} from '../src/auth-controller.ts';
const user='b1000000-0000-4000-8000-000000000001',other='b1000000-0000-4000-8000-000000000002';
const fresh:AuthSession={userId:user,accessToken:'fixture.access',refreshToken:'fixture-refresh',expiresAt:61000};
const deferred=<T>()=>{let resolve!:(v:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};};
const tick=()=>new Promise<void>(r=>setImmediate(r));
function fixture(){
 let restored:Promise<unknown>|unknown=null,clearFails=false,wrongSubject=false,sequence=0,clock=1000;const events:string[]=[],closed:AccessLease[]=[];
 const provider={signIn:async()=>fresh,refresh:async()=>fresh,restore:async()=>{events.push('restore');return restored;},forget:async()=>{events.push('forget');if(clearFails)throw Error('Private storage error');return true;},revoke:async()=>{events.push('revoke');return true;}};
 const auth=createAuthController({provider,transport:{signOut:()=>{events.push('transport-out');},bindSession:async(input)=>{events.push('bind');const lease:AccessLease={userId:wrongSubject?other:input.userId,sessionKey:input.sessionKey,close:()=>{closed.push(lease);}};return{ok:true as const,value:lease};}},authorizeCompany:async()=>false,clearPrivateView:()=>undefined,createSessionKey:()=> 'fixture-owner-'+String(++sequence),now:()=>clock,schedule:()=>()=>{},timeoutMs:1000});
 return{auth,events,closed,setRestore(value:unknown){restored=value;},expire(){clock=62000;},failClear(){clearFails=true;},wrongSubject(){wrongSubject=true;}};
}

test('empty restore is a clean fresh install, while successful restore uses normal subject-bound bind',async()=>{
 const empty=fixture();assert.equal(await empty.auth.restore(),false);assert.equal(empty.auth.snapshot().status,'signed-out');assert.equal(empty.auth.snapshot().error,null);assert(!empty.events.includes('bind'));empty.auth.closeMemory();
 const live=fixture();live.setRestore(fresh);assert.equal(await live.auth.restore(),true);assert(live.events.includes('bind'));assert.equal(live.auth.currentLease()?.userId,user);assert.equal(live.auth.snapshot().companyId,null);assert(!JSON.stringify(live.auth.snapshot()).includes('fixture-refresh'));live.auth.closeMemory();assert(!live.events.includes('forget'));assert(!live.events.includes('revoke'));
});

test('restore still refuses a foreign bind result and closes the candidate lease',async()=>{
 const f=fixture();f.setRestore(fresh);f.wrongSubject();assert.equal(await f.auth.restore(),false);assert.equal(f.auth.snapshot().status,'signed-out');assert.equal(f.auth.currentLease(),null);assert.equal(f.closed.length,1);f.auth.closeMemory();
});

test('logout without RAM session invokes forget and prevents a late restore from binding',async()=>{
 const f=fixture(),held=deferred<AuthSession>();f.setRestore(held.promise);const restoring=f.auth.restore();await tick();const loggingOut=f.auth.signOut();assert.equal(f.auth.snapshot().status,'signed-out');assert.equal(f.events.filter(e=>e==='forget').length,1);assert.equal(await restoring,false);assert.deepEqual(await loggingOut,{remoteConfirmed:false,localCleared:true});held.resolve(fresh);await tick();assert(!f.events.includes('bind'));assert.equal(await f.auth.restore(),false);f.auth.closeMemory();
});

test('invalid new signIn also cancels startup restore and cannot auto-restore after that attempt',async()=>{
 const f=fixture(),held=deferred<AuthSession>();f.setRestore(held.promise);const restoring=f.auth.restore();await tick();assert.equal(await f.auth.signIn('invalid','fixture'),false);assert.equal(await restoring,false);held.resolve(fresh);await tick();assert.equal(await f.auth.restore(),false);assert.equal(f.events.filter(e=>e==='restore').length,1);assert(!f.events.includes('bind'));f.auth.closeMemory();
});

test('explicit logout captures clear before publishing and still revokes when storage clear fails',async()=>{
 const f=fixture();assert(await f.auth.signIn('fixture@example.invalid','fixture'));f.failClear();const seen:string[]=[];f.auth.subscribe(()=>{seen.push(f.events.at(-1)!);});const loggingOut=f.auth.signOut();assert.equal(f.auth.currentLease(),null);const result=await loggingOut;assert.equal(result.remoteConfirmed,true);assert.equal(result.localCleared,false);assert(f.events.indexOf('forget')<f.events.lastIndexOf('transport-out'));assert(f.events.includes('revoke'));assert(seen.length>0);f.auth.closeMemory();
});

test('RAM close aborts a pending restore without clear/revoke and prevents future commands',async()=>{
 const f=fixture(),held=deferred<AuthSession>();f.setRestore(held.promise);const restoring=f.auth.restore();await tick();f.auth.closeMemory();assert.equal(await restoring,false);held.resolve(fresh);await tick();assert.equal(await f.auth.signIn('fixture@example.invalid','fixture'),false);assert.equal(await f.auth.restore(),false);await f.auth.signOut();assert(!f.events.includes('forget'));assert(!f.events.includes('revoke'));assert(!f.events.includes('bind'));
});

test('only an exact expired-session state permits another restore; generic failure and explicit logout do not',async()=>{
 const f=fixture();assert(await f.auth.signIn('fixture@example.invalid','fixture'));f.expire();assert.equal(f.auth.resume(),false);assert.equal(f.auth.snapshot().error,'Sua sessão expirou. Entre novamente.');f.setRestore({...fresh,expiresAt:122000});assert(await f.auth.restore());assert.equal(f.auth.snapshot().status,'authenticated');await f.auth.signOut();assert.equal(await f.auth.restore(),false);f.auth.closeMemory();
});
