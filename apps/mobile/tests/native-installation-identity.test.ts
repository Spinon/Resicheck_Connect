import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeInstallationIdentity,isInstallationUuidV4} from '../src/native-installation-identity.ts';
const projectRef='abcdefghijklmnopqrst',installationId='12345678-1234-4123-8123-123456789abc';
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}

test('explicit reads coalesce, cache the public native ID and never put it in snapshots',async()=>{
  let calls=0;const gate=deferred<{projectRef:string;installationId:string}>(),api=createNativeInstallationIdentity({projectRef,native:{getOrCreate:async()=>{calls++;return gate.promise;}}});
  assert.deepEqual(api.snapshot(),{status:'idle'});const a=api.read(),b=api.read();assert.equal(a,b);assert.deepEqual(api.snapshot(),{status:'loading'});await Promise.resolve();assert.equal(calls,1);
  gate.resolve({projectRef,installationId});assert.deepEqual(await a,{status:'ready',installationId});assert.deepEqual(await api.read(),{status:'ready',installationId});assert.equal(calls,1);
  assert.deepEqual(api.snapshot(),{status:'ready'});assert(!JSON.stringify(api.snapshot()).includes(installationId));api.close();assert.deepEqual(await api.read(),{status:'closed'});
});

test('strict project, exact response keys, UUID version/variant/case and primitive types are mandatory',async()=>{
  for(const raw of [null,[],{projectRef:'differentprojectxxxx',installationId},{projectRef,installationId,userId:'extra'},
    {projectRef,installationId:installationId.toUpperCase()},{projectRef,installationId:installationId.replace('-4123-','-3123-')},
    {projectRef,installationId:installationId.replace('-8123-','-7123-')},{projectRef,installationId:' '+installationId},{projectRef,installationId:123}]){
    const api=createNativeInstallationIdentity({projectRef,native:{getOrCreate:async()=>raw as {projectRef:string;installationId:string}}});
    assert.deepEqual(await api.read(),{status:'unavailable'});assert.deepEqual(api.snapshot(),{status:'unavailable'});api.close();
  }
  assert(isInstallationUuidV4(installationId));assert.equal(isInstallationUuidV4({toString:()=>installationId}),false);
});

test('configuration and native reply getters are captured once, including a reentrant coalesced read',async()=>{
  const reads=new Map<string,number>(),once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);if(reads.get(key)!==1)throw Error('Reread');return value;};
  const native={get getOrCreate(){return once('method',async()=>({get projectRef(){return once('reply-project',projectRef) as string;},get installationId(){return once('reply-id',installationId) as string;}})) as ()=>Promise<{projectRef:string;installationId:string}>;}};
  const api=createNativeInstallationIdentity({get projectRef(){return once('config-project',projectRef) as string;},get native(){return once('native',native) as typeof native;}});
  let nested:Promise<unknown>|null=null;const unsubscribe=api.subscribe(()=>{if(api.snapshot().status==='loading')nested=api.read();});const pending=api.read();assert.equal(nested,pending);
  assert.deepEqual(await pending,{status:'ready',installationId});assert([...reads.values()].every(n=>n===1));unsubscribe();api.close();
});

test('close settles an uncooperative native read immediately and ignores its eventual success',async()=>{
  const gate=deferred<{projectRef:string;installationId:string}>(),api=createNativeInstallationIdentity({projectRef,native:{getOrCreate:()=>gate.promise}}),pending=api.read();await Promise.resolve();api.close();
  assert.deepEqual(await pending,{status:'closed'});assert.deepEqual(api.snapshot(),{status:'closed'});gate.resolve({projectRef,installationId});await new Promise<void>(r=>setImmediate(r));
  assert.deepEqual(api.snapshot(),{status:'closed'});assert.deepEqual(await api.read(),{status:'closed'});
});

test('close before dispatch and reentrant close during reply projection cannot expose an ID',async()=>{
  let calls=0;const api=createNativeInstallationIdentity({projectRef,native:{getOrCreate:async()=>{calls++;return{projectRef,installationId};}}}),pending=api.read();api.close();assert.deepEqual(await pending,{status:'closed'});assert.equal(calls,0);
  let second:ReturnType<typeof createNativeInstallationIdentity>;second=createNativeInstallationIdentity({projectRef,native:{getOrCreate:async()=>({projectRef,get installationId(){second.close();return installationId;}})}});
  assert.deepEqual(await second.read(),{status:'closed'});assert.deepEqual(second.snapshot(),{status:'closed'});
});

test('native failures are generic and retryable without generating identity in JS',async()=>{
  let calls=0;const api=createNativeInstallationIdentity({projectRef,native:{getOrCreate:async()=>{if(++calls===1)throw Error('Private '+installationId);return{projectRef,installationId};}}});
  assert.deepEqual(await api.read(),{status:'unavailable'});assert(!JSON.stringify(api.snapshot()).includes(installationId));assert.deepEqual(await api.read(),{status:'ready',installationId});assert.equal(calls,2);api.close();
  assert.throws(()=>createNativeInstallationIdentity({projectRef:'bad',native:{getOrCreate:async()=>({projectRef,installationId})}}),{message:'Installation unavailable'});
});
