import test from 'node:test';import assert from 'node:assert/strict';
import {createPersistentAuthProvider,type SecureSessionRecord,type SecureSessionStore} from '../src/persistent-auth-provider.ts';
import {createAuthController,type AuthSession} from '../src/auth-controller.ts';
import type {createSupabaseAuthProvider} from '../src/supabase-auth-provider.ts';
import {AUTH_ERROR_FALLBACK} from '../src/public-auth-error.ts';
const a='c1000000-0000-4000-8000-000000000001',b='c1000000-0000-4000-8000-000000000002';
const signal=()=>new AbortController().signal,credentials={email:'recovery@example.invalid',password:'fictitious-password'};
const stored=(user=a,n=1):SecureSessionRecord=>({schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',userId:user,refreshToken:'fictitious-refresh-'+n});
const fresh=(user=a,n=2,expiresAt=61000):AuthSession=>({userId:user,accessToken:'fictitious.access.'+n,refreshToken:'fictitious-refresh-'+n,expiresAt});
const defer=<T>()=>{let resolve!:(v:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve};};
const tick=()=>new Promise<void>(r=>setImmediate(r));
function fixture(){
 let value:SecureSessionRecord|null=stored(),epoch=0,clock=1000,networkError:unknown=null,claimError=false,saveError:unknown=null,nextUser=a,serial=1;
 let heldRefresh:ReturnType<typeof defer<AuthSession>>|null=null,heldSave:ReturnType<typeof defer<void>>|null=null,heldClaim:ReturnType<typeof defer<void>>|null=null;
 const events:{kind:string;epoch?:number;token?:string}[]=[];
 const store:SecureSessionStore={claim:async()=>{events.push({kind:'claim'});if(heldClaim){const hold=heldClaim;heldClaim=null;await hold.promise;}if(claimError)throw Error('Fictitious storage unavailable');return{epoch:++epoch,record:value};},save:async(e,r)=>{events.push({kind:'save',epoch:e,token:r.refreshToken});if(heldSave){const hold=heldSave;heldSave=null;await hold.promise;}if(saveError)throw saveError;if(e!==epoch)return false;value={...r};return true;},clear:async e=>{events.push({kind:'clear',epoch:e});if(e!==epoch)return false;value=null;epoch++;return true;}};
 const base={passwordReset:{} as ReturnType<typeof createSupabaseAuthProvider>['passwordReset'],signIn:async()=>{events.push({kind:'signIn'});if(networkError)throw networkError;return fresh(nextUser,++serial,clock+60000);},refresh:async(token:string)=>{events.push({kind:'refresh',token});if(heldRefresh){const hold=heldRefresh;heldRefresh=null;return hold.promise;}if(networkError)throw networkError;return fresh(nextUser,++serial,clock+60000);},signUp:async()=>{events.push({kind:'signUp'});return{status:'submitted' as const};},revoke:async()=>{events.push({kind:'revoke'});return true;},dispose:()=>{events.push({kind:'dispose'});}};
 const provider=createPersistentAuthProvider({base:base as ReturnType<typeof createSupabaseAuthProvider>,store,now:()=>clock});
 return{provider,events,store,read:()=>value,count:(kind:string)=>events.filter(e=>e.kind===kind).length,time:(n:number)=>{clock=n;},network:(code?:string)=>{networkError=code===undefined?null:{code,message:'fictitious-private-diagnostic'};},storage:(failure:unknown)=>{saveError=failure;},failClaim:()=>{claimError=true;},other:()=>{nextUser=b;},steal:()=>{epoch++;value=stored(b,9);},holdRefresh(){heldRefresh=defer<AuthSession>();return heldRefresh;},holdSave(){heldSave=defer<void>();return heldSave;},holdClaim(){heldClaim=defer<void>();return heldClaim;}};
}
function compose(f:ReturnType<typeof fixture>){
 const binds:{user:string;sessionKey:string}[]=[],timers:{fn:()=>void;active:boolean;ms:number}[]=[];let keys=0;
 const auth=createAuthController({provider:f.provider,transport:{signOut:()=>{},bindSession:async input=>{binds.push({user:input.userId,sessionKey:input.sessionKey});return{ok:true as const,value:{userId:input.userId,sessionKey:input.sessionKey,close:()=>{}}};}},authorizeCompany:async()=>false,clearPrivateView:()=>undefined,createSessionKey:()=> 'fictitious-owner-'+(++keys),now:()=>1000,schedule:(fn,ms)=>{const t={fn,active:true,ms};timers.push(t);return()=>{t.active=false;};},timeoutMs:1000});
 return{auth,binds,timers,close:()=>{auth.closeMemory();f.provider.dispose();}};
}

test('offline cold start retains the claimed subject and explicit retry succeeds without password or another claim',async()=>{
 const f=fixture();f.network('auth_unavailable');await assert.rejects(f.provider.restore(signal()),{code:'auth_unavailable'});assert(f.provider.canRestore());assert.deepEqual(f.read(),stored());f.network();assert.equal((await f.provider.restore(signal()))?.userId,a);assert.equal(f.count('claim'),1);assert.equal(f.count('refresh'),2);assert.equal(f.count('signIn')+f.count('signUp')+f.count('clear'),0);f.provider.dispose();
});
for(const code of ['over_request_rate_limit','over_email_send_rate_limit'])test('explicit retry after admitted transient '+code,async()=>{
 const f=fixture();f.network(code);await assert.rejects(f.provider.restore(signal()),{code});assert(f.provider.canRestore());assert.equal(f.count('refresh'),1);f.network();assert(await f.provider.restore(signal()));assert.equal(f.count('claim'),1);f.provider.dispose();
});
for(const code of ['session_expired','session_not_found','invalid_credentials','refresh_token_not_found','refresh_token_already_used'])test('trusted terminal '+code+' disables retry without clearing another owner',async()=>{
 const f=fixture();f.network(code);await assert.rejects(f.provider.restore(signal()),{code:code.startsWith('refresh_token_')?'session_expired':code});assert(!f.provider.canRestore());assert.equal(await f.provider.restore(signal()),null);assert.equal(f.count('claim'),1);assert.equal(f.count('refresh'),1);assert.equal(f.count('clear'),0);assert.deepEqual(f.read(),stored());f.provider.dispose();
});
test('unknown base diagnostics remain generic and never trigger automatic work or expose raw text',async()=>{
 const f=fixture();f.network('not-an-admitted-code');await assert.rejects(f.provider.restore(signal()),{code:'auth_unavailable'});assert(f.provider.canRestore());await tick();assert.equal(f.count('refresh'),1);assert.equal(f.count('save'),0);f.provider.dispose();
});
test('subject mismatch disables retry and cannot replace the encrypted owner record',async()=>{
 const f=fixture();f.other();await assert.rejects(f.provider.restore(signal()),{code:'auth_unavailable'});assert(!f.provider.canRestore());assert.deepEqual(f.read(),stored());assert.equal(f.count('save')+f.count('clear'),0);f.provider.dispose();
});
test('failed initial claim without an established owner never enables blind reclaim',async()=>{
 const f=fixture();f.failClaim();await assert.rejects(f.provider.restore(signal()));assert(!f.provider.canRestore());assert.equal(await f.provider.restore(signal()),null);assert.equal(f.count('claim'),1);assert.equal(f.count('refresh'),0);f.provider.dispose();
});
test('unconfirmed rotated credential retries only its owned CAS commit before any new refresh',async()=>{
 const f=fixture();f.storage(Error('Fictitious locked storage'));await assert.rejects(f.provider.restore(signal()));assert(f.provider.canRestore());assert.deepEqual(f.read(),stored());f.storage(null);assert.equal((await f.provider.restore(signal()))?.refreshToken,'fictitious-refresh-2');assert.equal(f.read()?.refreshToken,'fictitious-refresh-2');assert.equal(f.count('claim'),1);assert.equal(f.count('refresh'),1);assert.equal(f.count('save'),2);assert(f.events.filter(e=>e.kind==='save').every(e=>e.token==='fictitious-refresh-2'));f.provider.dispose();
});
test('process-blocked storage never admits a session or loops network on repeated explicit attempts',async()=>{
 const f=fixture();f.storage({code:'fictitious-storage-unavailable'});for(let i=0;i<3;i++)await assert.rejects(f.provider.restore(signal()),{code:'auth_unavailable'});assert.equal(f.count('refresh'),1);assert.equal(f.count('claim'),1);assert.equal(f.count('save'),3);assert.deepEqual(f.read(),stored());f.provider.dispose();
});
test('expired pending access JWT first commits its rotated refresh then refreshes only the new token',async()=>{
 const f=fixture();f.storage(Error('Fictitious store'));await assert.rejects(f.provider.restore(signal()));f.time(62000);f.storage(null);assert.equal((await f.provider.restore(signal()))?.refreshToken,'fictitious-refresh-3');assert.deepEqual(f.events.map(e=>e.kind),['claim','refresh','save','save','refresh','save']);assert.deepEqual(f.events.filter(e=>e.kind==='refresh').map(e=>e.token),['fictitious-refresh-1','fictitious-refresh-2']);assert.equal(f.count('claim'),1);f.provider.dispose();
});
test('CAS loss on pending commit permanently denies retry and never claims or clears the newer account',async()=>{
 const f=fixture();f.storage(Error('Fictitious storage'));await assert.rejects(f.provider.restore(signal()));f.steal();f.storage(null);await assert.rejects(f.provider.restore(signal()));assert(!f.provider.canRestore());assert.equal(await f.provider.restore(signal()),null);assert.equal(f.read()?.userId,b);assert.equal(f.count('claim'),1);assert.equal(f.count('refresh'),1);assert.equal(f.count('clear'),0);assert.equal(await f.provider.forget(signal()),false);assert.equal(f.read()?.userId,b);f.provider.dispose();
});
test('concurrent initial restores share one promise and one network rotation',async()=>{
 const f=fixture(),held=f.holdRefresh(),first=f.provider.restore(signal()),joined=f.provider.restore(signal());assert.equal(joined,first);await tick();assert(!f.provider.canRestore());assert.equal(f.count('claim'),1);assert.equal(f.count('refresh'),1);held.resolve(fresh());assert.equal(await joined,await first);assert.equal(f.count('save'),1);f.provider.dispose();
});
test('concurrent pending-commit retries share the same CAS and do not refresh again',async()=>{
 const f=fixture();f.storage(Error('Fictitious storage'));await assert.rejects(f.provider.restore(signal()));f.storage(null);const held=f.holdSave(),first=f.provider.restore(signal()),second=f.provider.restore(signal());assert.equal(first,second);await tick();assert.equal(f.count('save'),2);assert.equal(f.count('refresh'),1);held.resolve();await first;f.provider.dispose();
});
test('aborting a joining caller cannot abort the owner restore operation',async()=>{
 const f=fixture(),held=f.holdRefresh(),first=f.provider.restore(signal()),joiner=new AbortController(),second=f.provider.restore(joiner.signal);joiner.abort();held.resolve(fresh());assert.equal(await first,await second);assert.equal(f.count('refresh'),1);f.provider.dispose();
});
test('cancelled claim does not acquire an owner or retry globally when the ignored-abort claim completes',async()=>{
 const f=fixture(),held=f.holdClaim(),caller=new AbortController(),pending=assert.rejects(f.provider.restore(caller.signal));await tick();caller.abort();await pending;assert(!f.provider.canRestore());held.resolve();await tick();assert(!f.provider.canRestore());assert.equal(await f.provider.restore(signal()),null);assert.equal(f.count('claim'),1);assert.equal(f.count('refresh')+f.count('save'),0);f.provider.dispose();
});
test('cancelled refresh cannot persist a late response; explicit recovery waits for old work and uses the same owner',async()=>{
 const f=fixture(),held=f.holdRefresh(),caller=new AbortController(),pending=assert.rejects(f.provider.restore(caller.signal));await tick();caller.abort();await pending;assert(!f.provider.canRestore());held.resolve(fresh());await tick();assert.equal(f.count('save'),0);assert(f.provider.canRestore());assert(await f.provider.restore(signal()));assert.equal(f.count('claim'),1);assert.equal(f.count('refresh'),2);f.provider.dispose();
});
test('explicit forget after failed restore clears the captured generation and suppresses recovery',async()=>{
 const f=fixture();f.network('auth_unavailable');await assert.rejects(f.provider.restore(signal()));assert(await f.provider.forget(signal()));f.network();assert(!f.provider.canRestore());assert.equal(await f.provider.restore(signal()),null);assert.equal(f.read(),null);assert.equal(f.count('claim'),1);f.provider.dispose();
});
test('forget while a pending CAS ignores abort invalidates the intent and late completion cannot restore',async()=>{
 const f=fixture();f.storage(Error('Fictitious store'));await assert.rejects(f.provider.restore(signal()));f.storage(null);const held=f.holdSave(),pending=assert.rejects(f.provider.restore(signal()));await tick();assert(await f.provider.forget(signal()));await pending;held.resolve();await tick();assert.equal(f.read(),null);assert(!f.provider.canRestore());assert.equal(await f.provider.restore(signal()),null);assert.equal(f.count('claim'),1);f.provider.dispose();
});
test('beginning signIn invalidates the previous retry, while a successful new signIn permits its own future recovery',async()=>{
 const f=fixture();f.network('auth_unavailable');await assert.rejects(f.provider.restore(signal()));await assert.rejects(f.provider.signIn(credentials,signal()));assert(!f.provider.canRestore());f.network();f.other();assert.equal((await f.provider.signIn(credentials,signal())).userId,b);assert(f.provider.canRestore());const claims=f.count('claim');assert.equal((await f.provider.restore(signal()))?.userId,b);assert.equal(f.count('claim'),claims);f.provider.dispose();
});
test('dispose drops recovery memory but does not erase the retained ciphertext or revoke',async()=>{
 const f=fixture();f.network('auth_unavailable');await assert.rejects(f.provider.restore(signal()));f.provider.dispose();assert(!f.provider.canRestore());await assert.rejects(f.provider.restore(signal()));assert.deepEqual(f.read(),stored());assert.equal(f.count('clear')+f.count('revoke'),0);
});
test('storage cannot spoof a trusted terminal Auth denial through its error code',async()=>{
 const f=fixture();f.storage({code:'session_expired',message:'Fictitious private diagnostic'});await assert.rejects(f.provider.restore(signal()),{code:'auth_unavailable'});assert(f.provider.canRestore());f.storage(null);assert(await f.provider.restore(signal()));assert.equal(f.count('refresh'),1);f.provider.dispose();
});
test('new signIn owner survives old pending-commit response and old intent never reclaims it',async()=>{
 const f=fixture();f.storage(Error('Fictitious store'));await assert.rejects(f.provider.restore(signal()));f.storage(null);const held=f.holdSave(),old=assert.rejects(f.provider.restore(signal()));await tick();f.other();await f.provider.signIn(credentials,signal());await old;held.resolve();await tick();assert.equal(f.read()?.userId,b);assert.equal((await f.provider.restore(signal()))?.userId,b);f.provider.dispose();
});
test('controller publishes retry availability after generic failure, binds on explicit success and hides all secrets',async()=>{
 const f=fixture(),c=compose(f),seen:boolean[]=[];c.auth.subscribe(()=>{seen.push(c.auth.canRestore());});f.network('auth_unavailable');assert.equal(await c.auth.restore(),false);assert.equal(c.auth.snapshot().error,AUTH_ERROR_FALLBACK);assert(c.auth.canRestore());assert(seen.includes(true));assert.equal(c.binds.length,0);f.network();assert(await c.auth.restore());assert.equal(c.binds[0]?.user,a);assert.equal(c.auth.snapshot().status,'authenticated');assert(!c.auth.canRestore());assert(!JSON.stringify(c.auth.snapshot()).includes('fictitious'));assert.equal(f.count('claim'),1);c.close();
});
test('controller concurrent explicit recovery is single-flight and binds only once',async()=>{
 const f=fixture(),c=compose(f);f.network('auth_unavailable');await c.auth.restore();f.network();const held=f.holdRefresh(),first=c.auth.restore(),second=c.auth.restore();assert.equal(first,second);await tick();assert(!c.auth.canRestore());held.resolve(fresh());assert(await first);assert(await second);assert.equal(c.binds.length,1);c.close();
});
test('controller invalid new login and explicit logout suppress the old retry even when provider still has an owned record',async()=>{
 const f=fixture(),c=compose(f);f.network('auth_unavailable');await c.auth.restore();assert(c.auth.canRestore());assert.equal(await c.auth.signIn('bad','fictitious'),false);assert(!c.auth.canRestore());assert.equal(await c.auth.restore(),false);await c.auth.signOut();assert(!c.auth.canRestore());assert.equal(f.read(),null);c.close();
});
test('controller timeout aborts binding admission and exposes only captured-owner retry after old work settles',async()=>{
 const f=fixture(),c=compose(f),held=f.holdRefresh(),pending=c.auth.restore();await tick();c.timers.find(t=>t.active&&t.ms===1000)!.fn();assert.equal(await pending,false);assert.equal(c.binds.length,0);assert(!c.auth.canRestore());held.resolve(fresh());await tick();assert(c.auth.canRestore());assert(await c.auth.restore());assert.equal(c.binds.length,1);assert.equal(f.count('claim'),1);c.close();
});
test('controller never binds pending access while storage remains unavailable',async()=>{
 const f=fixture(),c=compose(f);f.storage(Error('Fictitious blocked storage'));for(let i=0;i<3;i++){assert.equal(await c.auth.restore(),false);assert.equal(c.auth.snapshot().status,'signed-out');assert.equal(c.binds.length,0);assert(c.auth.canRestore());}assert.equal(f.count('refresh'),1);c.close();
});

test('late cancelled work notifies the recovery boolean without replacing the signed-out AuthView',async()=>{
 const f=fixture(),c=compose(f),held=f.holdRefresh(),pending=c.auth.restore();await tick();c.timers.find(t=>t.active&&t.ms===1000)!.fn();assert.equal(await pending,false);const before=c.auth.snapshot();assert(!c.auth.canRestore());let changed=0;c.auth.subscribe(()=>{if(c.auth.canRestore())changed++;});held.resolve(fresh());await tick();const after=c.auth.snapshot();assert.equal(after,before);assert.equal(changed,1);assert.equal(f.count('refresh'),1);assert.equal(f.count('save')+f.count('clear'),0);assert.equal(c.binds.length,0);c.close();
});
test('normal generic restore failure notifies boolean availability after its single-flight guard clears',async()=>{
 const f=fixture(),c=compose(f),snapshots:ReturnType<typeof c.auth.snapshot>[]=[];c.auth.subscribe(()=>{snapshots.push(c.auth.snapshot());});f.network('auth_unavailable');assert.equal(await c.auth.restore(),false);assert(c.auth.canRestore());const signed=snapshots.filter(s=>s.status==='signed-out'&&s.error===AUTH_ERROR_FALLBACK);assert.equal(signed.length,2);assert.equal(signed[0],signed[1]);c.close();
});
test('closing controller unsubscribes recovery availability and late jobs cannot republish its view',async()=>{
 const f=fixture(),c=compose(f),held=f.holdRefresh(),pending=c.auth.restore();await tick();c.auth.closeMemory();assert.equal(await pending,false);const before=c.auth.snapshot();let events=0;c.auth.subscribe(()=>{events++;});held.resolve(fresh());await tick();assert.equal(c.auth.snapshot(),before);assert.equal(events,0);assert(!c.auth.canRestore());f.provider.dispose();
});
