import test from 'node:test';
import assert from 'node:assert/strict';
import {createInstallationStartupController,type InstallationStartupIdentity} from '../src/installation-startup-controller.ts';
import {createNativeInstallationIdentity} from '../src/native-installation-identity.ts';
const projectRef='abcdefghijklmnopqrst',installationId='12345678-1234-4123-8123-123456789abc';
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}
function fixture(){
  const timers=new Set<()=>void>();let factories=0,reads=0,created=0,disposed=0;
  const hooks={read:async()=>({projectRef,installationId}),create:(id:string)=>({id}),dispose:(_runtime:{id:string}):void|Promise<void>=>{}};
  const controller=createInstallationStartupController({projectRef,createIdentity:ref=>{factories++;assert.equal(ref,projectRef);return createNativeInstallationIdentity({projectRef:ref,native:{getOrCreate:async()=>{reads++;return hooks.read();}}});},
    createRuntime:id=>{created++;return hooks.create(id);},disposeRuntime:runtime=>{disposed++;return hooks.dispose(runtime);},schedule:(fn)=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:100});
  return{controller,hooks,timers,counts:()=>({factories,reads,created,disposed}),timeout:()=>{for(const fn of [...timers])fn();}};
}

test('startup coalesces concurrent reads and creates a runtime only after approved project/v4 identity',async()=>{
  const f=fixture(),gate=deferred<{projectRef:string;installationId:string}>();f.hooks.read=()=>gate.promise;
  const a=f.controller.retry(),b=f.controller.retry();assert.equal(a,b);assert.deepEqual(f.controller.snapshot(),{stage:'loading',pending:true,canRetry:false});await flush();assert.deepEqual(f.counts(),{factories:1,reads:1,created:0,disposed:0});
  gate.resolve({projectRef,installationId});assert(await a);assert.equal(f.controller.currentRuntime()!.id,installationId);assert.deepEqual(f.controller.snapshot(),{stage:'ready',pending:false,canRetry:false});assert(!JSON.stringify(f.controller.snapshot()).includes(installationId));
  assert(await f.controller.retry());assert.equal(f.counts().created,1);f.controller.close();f.controller.close();assert.equal(f.counts().disposed,1);
});

test('presentation timeout never cancels native work or opens automatically on late success; explicit retry uses same shim cache',async()=>{
  const f=fixture(),gate=deferred<{projectRef:string;installationId:string}>();f.hooks.read=()=>gate.promise;const initial=f.controller.retry();await flush();f.timeout();assert.equal(await initial,false);
  assert.deepEqual(f.controller.snapshot(),{stage:'waiting',pending:true,canRetry:false});assert.equal(await f.controller.retry(),false);assert.equal(f.counts().reads,1);assert.equal(f.counts().created,0);
  gate.resolve({projectRef,installationId});await flush();assert.deepEqual(f.controller.snapshot(),{stage:'unavailable',pending:false,canRetry:true});assert.equal(f.counts().created,0);
  assert(await f.controller.retry());assert.equal(f.counts().reads,1);assert.equal(f.counts().factories,1);assert.equal(f.counts().created,1);f.controller.close();
});

test('missing native bridge factory failure is generic and can retry explicitly without creating an app first',async()=>{
  let factories=0,created=0;const controller=createInstallationStartupController({projectRef,createIdentity:ref=>{if(++factories===1)throw Error('Missing NativeModules private detail');return createNativeInstallationIdentity({projectRef:ref,native:{getOrCreate:async()=>({projectRef,installationId})}});},createRuntime:()=>{created++;return{};},disposeRuntime:()=>{},schedule:()=>()=>{}});
  assert.equal(await controller.retry(),false);assert.deepEqual(controller.snapshot(),{stage:'unavailable',pending:false,canRetry:true});assert.equal(created,0);assert(!JSON.stringify(controller.snapshot()).includes('NativeModules'));
  assert(await controller.retry());assert.equal(factories,2);assert.equal(created,1);controller.close();
});

test('native failure uses same identity owner for retry and runtime construction failure never resets identity',async()=>{
  const f=fixture();let fail=true;f.hooks.read=async()=>{if(fail)throw Error('Native failure '+installationId);return{projectRef,installationId};};assert.equal(await f.controller.retry(),false);assert.equal(f.counts().created,0);
  fail=false;f.hooks.create=()=>{throw Error('Runtime private failure');};assert.equal(await f.controller.retry(),false);assert.equal(f.counts().factories,1);assert.equal(f.counts().reads,2);
  f.hooks.create=id=>({id});assert(await f.controller.retry());assert.equal(f.counts().reads,2);assert.equal(f.counts().factories,1);f.controller.close();assert.equal(f.counts().disposed,1);
});

test('close before dispatch or during native wait settles safely and late completion cannot create a runtime',async()=>{
  const early=fixture(),pending=early.controller.retry();early.controller.close();assert.equal(await pending,false);await flush();assert.equal(early.counts().factories,0);
  const f=fixture(),gate=deferred<{projectRef:string;installationId:string}>();f.hooks.read=()=>gate.promise;const waiting=f.controller.retry();await flush();f.controller.close();assert.equal(await waiting,false);assert.equal(await f.controller.retry(),false);
  gate.resolve({projectRef,installationId});await flush();assert.equal(f.counts().created,0);assert.equal(f.controller.currentRuntime(),null);assert.deepEqual(f.controller.snapshot(),{stage:'closed',pending:false,canRetry:false});
});

test('reentrant close during identity factory closes that newly acquired identity and never calls read',async()=>{
  let reads=0,closes=0;let controller:ReturnType<typeof createInstallationStartupController<object>>;
  controller=createInstallationStartupController({projectRef,createIdentity:()=>{controller.close();return{read:async()=>{reads++;return{status:'ready',installationId};},close:()=>{closes++;}};},createRuntime:()=>({}),disposeRuntime:()=>{},schedule:()=>()=>{}});
  assert.equal(await controller.retry(),false);assert.equal(reads,0);assert.equal(closes,1);assert.equal(controller.currentRuntime(),null);
});

test('reentrant close during runtime construction or ready notification disposes runtime once',async()=>{
  const f=fixture();f.hooks.create=id=>{f.controller.close();return{id};};assert.equal(await f.controller.retry(),false);assert.equal(f.counts().created,1);assert.equal(f.counts().disposed,1);f.controller.close();assert.equal(f.counts().disposed,1);
  const g=fixture();g.controller.subscribe(()=>{if(g.controller.snapshot().stage==='ready')g.controller.close();});assert.equal(await g.controller.retry(),false);assert.equal(g.counts().disposed,1);assert.equal(g.controller.currentRuntime(),null);
});

test('invalid project/identity shape cannot instantiate an app and result getters are captured once',async()=>{
  let factories=0;const invalid=createInstallationStartupController({projectRef:'bad',createIdentity:()=>{factories++;throw Error();},createRuntime:()=>({}),disposeRuntime:()=>{},schedule:()=>()=>{}});assert.equal(await invalid.retry(),false);assert.equal(factories,0);invalid.close();
  for(const result of [{status:'ready',installationId:'not-v4'},{status:'ready',installationId,debug:'private'},{status:'unavailable'},null]){
    let created=0;const c=createInstallationStartupController({projectRef,createIdentity:()=>({read:async()=>result as Awaited<ReturnType<InstallationStartupIdentity['read']>>,close:()=>{}}),createRuntime:()=>{created++;return{};},disposeRuntime:()=>{},schedule:()=>()=>{}});assert.equal(await c.retry(),false);assert.equal(created,0);c.close();
  }
  let reads=0;const c=createInstallationStartupController({projectRef,createIdentity:()=>({read:async()=>({status:'ready',get installationId(){return ++reads===1?installationId:'invalid';}}),close:()=>{}}),createRuntime:id=>({id}),disposeRuntime:()=>{},schedule:()=>()=>{}});assert(await c.retry());assert.equal(reads,1);c.close();
});

test('retry from a loading observer remains coalesced; close from that observer schedules no stray native work',async()=>{
  const f=fixture();f.hooks.read=async()=>{throw Error('First failure');};assert.equal(await f.controller.retry(),false);
  let nested:Promise<boolean>|null=null;const stop=f.controller.subscribe(()=>{if(f.controller.snapshot().stage==='loading'){nested=f.controller.retry();f.controller.close();}});const pending=f.controller.retry();assert.equal(nested,pending);assert.equal(await pending,false);await flush();assert.equal(f.counts().reads,1);assert.equal(f.timers.size,0);stop();
});

test('async disposer failures and timer failures stay generic and never create concurrent writers',async()=>{
  const f=fixture();assert(await f.controller.retry());f.hooks.dispose=async()=>{throw Error('Private disposal failure');};assert.doesNotThrow(()=>f.controller.close());await flush();assert.equal(f.counts().disposed,1);
  let reads=0;const gate=deferred<Awaited<ReturnType<InstallationStartupIdentity['read']>>>(),c=createInstallationStartupController({projectRef,createIdentity:()=>({read:()=>{reads++;return gate.promise;},close:()=>{}}),createRuntime:()=>({}),disposeRuntime:()=>{},schedule:()=>{throw Error('Timer failed');}});
  assert.equal(await c.retry(),false);await flush();assert.equal(reads,1);assert.deepEqual(c.snapshot(),{stage:'waiting',pending:true,canRetry:false});assert.equal(await c.retry(),false);assert.equal(reads,1);gate.resolve({status:'ready',installationId});await flush();assert.equal(c.currentRuntime(),null);c.close();
});
