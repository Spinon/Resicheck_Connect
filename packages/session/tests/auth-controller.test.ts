import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthController, type AuthSession, type AccessLease } from '../src/auth-controller.ts';
import { createSessionRpcTransport } from '../../chat-client/src/session-rpc.ts';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const ca='00000000-0000-4000-8000-000000000003',cb='00000000-0000-4000-8000-000000000004',cc='00000000-0000-4000-8000-000000000005';
const credentials={email:'synthetic@example.invalid',password:'  synthetic-password  '};
const tokens=(userId=a,suffix='A'):AuthSession=>({userId,accessToken:'synthetic-access-'+suffix,refreshToken:'synthetic-refresh-'+suffix,expiresAt:5000});
function deferred<T>(){let resolve!:(v:T)=>void;return{promise:new Promise<T>(r=>{resolve=r;}),resolve:(v:T)=>resolve(v)};}
function clock(){let timestamp=1000,failCancel=false;const jobs=new Set<{fn:()=>void;ms:number}>();return{now:()=>timestamp,set:(n:number)=>{timestamp=n;},failCancel:()=>{failCancel=true;},schedule:(fn:()=>void,ms:number)=>{const j={fn,ms};jobs.add(j);return()=>{jobs.delete(j);if(failCancel)throw Error('synthetic-private');};},fire:(ms:number)=>{for(const j of [...jobs])if(j.ms===ms){jobs.delete(j);j.fn();}},count:()=>jobs.size};}
function setup(){
  const time=clock(),closed:string[]=[],bindings:unknown[]=[],revoked:AuthSession[]=[],entered:unknown[]=[],renewed:string[]=[],companies:string[]=[];
  let key=0,clears=0,signouts=0,active:AccessLease|null=null;
  const lease=(input:{userId:string;sessionKey:string}):AccessLease=>Object.freeze({userId:input.userId,sessionKey:input.sessionKey,close:()=>{closed.push(input.sessionKey);if(active?.sessionKey===input.sessionKey)active=null;}});
  const ports={signIn:async(_c:typeof credentials,_s:AbortSignal):Promise<unknown>=>tokens(),refresh:async(_t:string,_s:AbortSignal):Promise<unknown>=>tokens(a,'B'),revoke:async(_s:AuthSession,_signal:AbortSignal):Promise<unknown>=>true,
    bind:async(input:{userId:string;sessionKey:string;accessToken:string;expiresAt:number}):Promise<Readonly<{ok:true;value:AccessLease}|{ok:false}>>=>{active=lease(input);return{ok:true,value:active};},
    authorize:async(_l:AccessLease,id:string,_s:AbortSignal):Promise<boolean>=>[ca,cb].includes(id),clear:():undefined=>{clears++;return undefined;}};
  const controller=createAuthController({provider:{signIn:(c,s)=>{entered.push(c);return ports.signIn(c,s);},refresh:(token,s)=>{renewed.push(token);return ports.refresh(token,s);},revoke:(session,s)=>{revoked.push(session);return ports.revoke(session,s);}},
    transport:{bindSession:input=>{bindings.push(input);return ports.bind(input);},signOut:()=>{signouts++;active?.close();active=null;}},
    authorizeCompany:(l,id,s)=>{companies.push(id);return ports.authorize(l,id,s);},clearPrivateView:()=>ports.clear(),createSessionKey:()=>`local-cycle-${++key}`,...time,timeoutMs:200});
  return{controller,ports,time,closed,bindings,revoked,entered,renewed,companies,lease,counts:()=>({clears,signouts})};
}
const login=(s:ReturnType<typeof setup>)=>s.controller.signIn(credentials.email,credentials.password);
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};

test('entry binds verified subject and projects only immutable public state; password stays exact',async()=>{
  const s=setup(),states:unknown[]=[];const unsubscribe=s.controller.subscribe(()=>{states.push(s.controller.snapshot());});
  assert.equal(await s.controller.signIn(' '+credentials.email+' ',credentials.password),true);assert.deepEqual(s.entered,[credentials]);assert(Object.isFrozen(s.entered[0]));
  assert.equal(s.controller.snapshot().userId,a);assert.equal(s.controller.snapshot().companyId,null);assert(Object.isFrozen(s.controller.snapshot()));
  assert(!JSON.stringify(states).includes('synthetic-access'));assert(!JSON.stringify(states).includes('synthetic-password'));assert(!JSON.stringify(states).includes('example.invalid'));
  assert.equal(s.controller.currentLease()?.userId,a);unsubscribe();await s.controller.signOut();assert.equal(s.time.count(),0);
});

test('invalid credentials never dispatch and public auth errors never reveal raw provider diagnostics',async()=>{
  const s=setup();assert.equal(await s.controller.signIn('bad',''),false);assert.equal(s.entered.length,0);
  s.ports.signIn=async()=>{throw{code:'invalid_credentials',message:'synthetic-private',details:'synthetic-private'};};
  assert.equal(await login(s),false);assert.equal(s.controller.snapshot().error,'E-mail ou senha inválidos.');assert.equal(s.bindings.length,0);
  s.ports.signIn=async()=>{throw Error('synthetic-private');};await login(s);assert(!JSON.stringify(s.controller.snapshot()).includes('synthetic-private'));
});

test('a late first sign-in cannot bind or replace a newer account',async()=>{
  const s=setup(),first=deferred<unknown>();s.ports.signIn=(_c)=>_c.email.startsWith('old')?first.promise:Promise.resolve(tokens(b,'B'));
  const old=s.controller.signIn('old@example.invalid',credentials.password);await flush();assert.equal(await s.controller.signIn('new@example.invalid',credentials.password),true);
  assert.equal(await old,false);first.resolve(tokens());await flush();assert.equal(s.controller.snapshot().userId,b);assert.equal(s.bindings.length,1);
});

test('logout during slow provider immediately clears state and late completion never reaches transport',async()=>{
  const s=setup(),pending=deferred<unknown>();s.ports.signIn=()=>pending.promise;const p=login(s);await flush();await s.controller.signOut();
  assert.equal(s.controller.snapshot().status,'signed-out');assert.equal(await p,false);pending.resolve(tokens());await flush();assert.equal(s.bindings.length,0);assert.equal(s.controller.currentLease(),null);
});

test('late successful binding closes only its old lease after a newer login',async()=>{
  const s=setup(),pending=deferred<Readonly<{ok:true;value:AccessLease}|{ok:false}>>();let calls=0,oldInput!:{userId:string;sessionKey:string};
  s.ports.bind=input=>{if(++calls===1){oldInput=input;return pending.promise;}return Promise.resolve({ok:true,value:s.lease(input)});};
  const old=login(s);await flush();await s.controller.signOut();assert.equal(await old,false);assert.equal(await login(s),true);const current=s.controller.currentLease();
  pending.resolve({ok:true,value:s.lease(oldInput)});await flush();assert(s.closed.includes(oldInput.sessionKey));assert.equal(s.controller.currentLease(),current);
});

test('refresh uses old refresh token, binds a fresh cycle and reauthorizes the selected company',async()=>{
  const s=setup();assert(await login(s));assert(await s.controller.selectCompany(ca));const old=s.controller.currentLease();
  const d=deferred<unknown>();s.ports.refresh=()=>d.promise;const refreshing=s.controller.refresh();assert.equal(s.controller.snapshot().status,'refreshing');assert.equal(s.controller.currentLease(),null);
  d.resolve(tokens(a,'B'));assert(await refreshing);assert.deepEqual(s.renewed,['synthetic-refresh-A']);assert.equal(s.controller.snapshot().companyId,ca);assert.deepEqual(s.companies,[ca,ca]);assert.notEqual(s.controller.currentLease()?.sessionKey,old?.sessionKey);
});

test('opaque refresh values are passed unchanged rather than interpreted as JWT or normalized',async()=>{
  const s=setup();s.ports.signIn=async()=>({...tokens(),refreshToken:'opaque+/=synthetic-value'});assert(await login(s));
  assert(await s.controller.refresh());assert.deepEqual(s.renewed,['opaque+/=synthetic-value']);
});

test('refresh with a different subject or mismatched transport identity fails closed',async()=>{
  const s=setup();await login(s);s.ports.refresh=async()=>tokens(b,'B');assert.equal(await s.controller.refresh(),false);assert.equal(s.controller.snapshot().userId,null);
  s.ports.bind=async input=>({ok:true,value:s.lease({...input,userId:b})});assert.equal(await login(s),false);assert.equal(s.controller.currentLease(),null);
});

test('company revoked during refresh is not silently restored',async()=>{
  const s=setup();await login(s);await s.controller.selectCompany(ca);s.ports.authorize=async()=>false;
  assert(await s.controller.refresh());assert.equal(s.controller.snapshot().status,'authenticated');assert.equal(s.controller.snapshot().companyId,null);assert(s.controller.snapshot().error);
});

test('company A/B/A races discard old approvals and denial never displays a previous company',async()=>{
  const s=setup();await login(s);const da=deferred<boolean>(),db=deferred<boolean>();let calls=0;
  s.ports.authorize=(_l,id)=>++calls===1?da.promise:calls===2?db.promise:Promise.resolve(id!==cc);
  const first=s.controller.selectCompany(ca);await flush();const second=s.controller.selectCompany(cb);await flush();const last=s.controller.selectCompany(ca);
  assert(await last);assert.equal(await first,false);assert.equal(await second,false);da.resolve(true);db.resolve(true);await flush();assert.equal(s.controller.snapshot().companyId,ca);
  assert.equal(await s.controller.selectCompany(cc),false);assert.equal(s.controller.snapshot().companyId,null);
});

test('company result after logout and another account cannot restore old company context',async()=>{
  const s=setup();await login(s);const d=deferred<boolean>();s.ports.authorize=()=>d.promise;const choosing=s.controller.selectCompany(ca);await flush();
  await s.controller.signOut();s.ports.signIn=async()=>tokens(b,'B');await login(s);d.resolve(true);assert.equal(await choosing,false);assert.equal(s.controller.snapshot().userId,b);assert.equal(s.controller.snapshot().companyId,null);
});

test('failed private cleanup blocks routes and closes transport instead of authenticating or selecting company',async()=>{
  const s=setup();s.ports.clear=()=>{throw Error('synthetic-private');};assert.equal(await login(s),false);assert.equal(s.controller.snapshot().status,'blocked');assert.equal(s.entered.length,0);
  s.ports.clear=()=>undefined;assert(await login(s));s.ports.clear=()=>{throw Error('synthetic-private');};assert.equal(await s.controller.selectCompany(ca),false);assert.equal(s.controller.snapshot().status,'blocked');assert.equal(s.controller.currentLease(),null);
});

test('one authentication deadline bounds provider and binding together; foreground catches paused expiry',async()=>{
  const s=setup(),d=deferred<unknown>();s.ports.signIn=()=>d.promise;const p=login(s);await flush();s.time.fire(200);assert.equal(await p,false);assert.equal(s.controller.snapshot().status,'signed-out');
  s.ports.signIn=async()=>tokens();await login(s);s.time.set(5000);assert.equal(s.controller.resume(),false);assert.equal(s.controller.snapshot().status,'signed-out');assert.equal(s.controller.currentLease(),null);
  d.resolve(tokens());await flush();assert.equal(s.controller.snapshot().status,'signed-out');
});

test('remote logout is pinned to old tokens and its delayed result cannot change a new login',async()=>{
  const s=setup();await login(s);const d=deferred<unknown>();s.ports.revoke=()=>d.promise;const loggingOut=s.controller.signOut();assert.equal(s.controller.snapshot().status,'signed-out');await flush();
  s.ports.signIn=async()=>tokens(b,'B');await login(s);assert.deepEqual(s.revoked,[tokens()]);d.resolve(false);assert.deepEqual(await loggingOut,{remoteConfirmed:false});assert.equal(s.controller.snapshot().userId,b);
});

test('remote logout deadline leaves local session denied and never exposes an offline error',async()=>{
  const s=setup();await login(s);s.ports.revoke=()=>new Promise(()=>{});const p=s.controller.signOut();await flush();s.time.fire(200);assert.deepEqual(await p,{remoteConfirmed:false});assert.equal(s.controller.currentLease(),null);assert.equal(s.controller.snapshot().error,null);
});

test('timer cleanup failure still closes transport and clears private state, then blocks routes',async()=>{
  const s=setup();await login(s);const before=s.counts();s.time.failCancel();await s.controller.signOut();
  assert.equal(s.controller.snapshot().status,'blocked');assert.equal(s.controller.currentLease(),null);assert(s.counts().signouts>before.signouts);assert(s.counts().clears>before.clears);assert(!JSON.stringify(s.controller.snapshot()).includes('synthetic-private'));
});

test('observer logout during activation cannot report a stale login success or restore a lease',async()=>{
  const s=setup();s.controller.subscribe(()=>{if(s.controller.snapshot().status==='authenticated')void s.controller.signOut();});
  assert.equal(await login(s),false);assert.equal(s.controller.snapshot().status,'signed-out');assert.equal(s.controller.currentLease(),null);await flush();assert.equal(s.controller.snapshot().status,'signed-out');
});

test('controller composes with candidate session HTTP transport using only fake fetch and tokens',async()=>{
  const time=clock(),calls:{url:string;header:string|null}[]=[],state={suffix:'A'};let key=0,cleared=0;
  const transport=createSessionRpcTransport({projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',publishableKey:'sb_publishable_synthetic_only',...time,timeoutMs:200,
    fetch:async(input,init)=>{calls.push({url:String(input),header:new Headers(init?.headers).get('Authorization')});return String(input).endsWith('/user')?Response.json({id:a,role:'authenticated'}):Response.json({accepted:'synthetic'});}});
  const controller=createAuthController({provider:{signIn:async()=>tokens(),refresh:async()=>tokens(a,state.suffix),revoke:async()=>true},transport,
    authorizeCompany:async(_l,id)=>id===ca,clearPrivateView:()=>{cleared++;return undefined;},createSessionKey:()=>`local-${++key}`,...time,timeoutMs:300});
  assert(await controller.signIn(credentials.email,credentials.password));assert(await controller.selectCompany(ca));const old=controller.currentLease()!;
  await old.rpc('send_text',{p_company:ca,p_conversation:cc,p_client_id:'id-1',p_body:'synthetic'},new AbortController().signal);
  state.suffix='B';assert(await controller.refresh());assert.equal(controller.snapshot().companyId,ca);
  assert.deepEqual(await old.rpc('send_text',{p_company:ca,p_conversation:cc,p_client_id:'id-1',p_body:'synthetic'},new AbortController().signal),{data:null,error:{code:'42501'}});
  assert.equal(calls.at(-1)?.header,'Bearer synthetic-access-B');assert(cleared>=3);await controller.signOut();assert.equal(time.count(),0);
});
