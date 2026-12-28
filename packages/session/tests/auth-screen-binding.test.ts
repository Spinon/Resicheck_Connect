import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthScreenBinding, type AppStatePort } from '../src/auth-screen-binding.ts';
import { createAuthController, type AuthView } from '../src/auth-controller.ts';
const user='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',a='00000000-0000-4000-8000-000000000003',b='00000000-0000-4000-8000-000000000004';
const initial:AuthView={status:'authenticated',userId:user,companyId:a,companyLoading:false,error:null};
function lifecycle(initial:unknown='active'){
  const handlers=new Map<string,Set<(state?:unknown)=>void>>(),subscriptions:{removed:boolean;remove:()=>void}[]=[];
  const port:AppStatePort={currentState:initial,addEventListener:(event,callback)=>{const set=handlers.get(event)??new Set();handlers.set(event,set);set.add(callback);const sub={removed:false,remove(){this.removed=true;set.delete(callback);}};subscriptions.push(sub);return sub;}};
  return{port,subscriptions,emit:(event:string,value?:unknown)=>{for(const cb of [...handlers.get(event)??[]])cb(value);},handlers};
}
function setup(state:unknown='active'){
  const app=lifecycle(state),listeners=new Set<()=>void>();let view={...initial},resumes=0;
  const control={snapshot:()=>view,resume:()=>{resumes++;return view.status==='authenticated';},subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};}};
  const binding=createAuthScreenBinding(control,app.port);
  return{app,control,binding,set:(next:AuthView)=>{view={...next};for(const cb of [...listeners])cb();},resumes:()=>resumes,listeners};
}

test('screen projection contains only selected IDs/routes and fixed notices, never extra Auth fields or raw errors',()=>{
  const s=setup();s.set({...initial,accessToken:'synthetic-private',logs:'synthetic-private'} as AuthView);assert.equal(s.binding.snapshot().route,'company');assert(!JSON.stringify(s.binding.snapshot()).includes('synthetic-private'));assert(Object.isFrozen(s.binding.snapshot()));
  s.set({...initial,status:'signed-out',userId:null,companyId:null,error:'synthetic-private'});assert.deepEqual(s.binding.snapshot(),{route:'signed-out',userId:null,companyId:null,notice:'AUTH_ERROR'});
});

test('unknown/background state hides identity; foreground checks expiry before any private frame',()=>{
  const s=setup(null);assert.equal(s.binding.snapshot().route,'suspended');const frames:unknown[]=[];s.binding.subscribe(()=>{frames.push(s.binding.snapshot());});
  s.control.resume=()=>{s.set({...initial,status:'signed-out',userId:null,companyId:null,error:'expired'});return false;};s.app.emit('change','active');
  assert.equal(s.binding.snapshot().route,'signed-out');assert(!JSON.stringify(frames).includes('"route":"company"'));
});

test('Android blur hides private context without logging out; old intent cannot run after focus returns',()=>{
  const s=setup(),old=s.binding.bindPrivateIntent();s.app.emit('blur');assert.equal(s.binding.snapshot().route,'suspended');assert.equal(s.control.snapshot().status,'authenticated');
  let calls=0;assert.equal(old(()=>{calls++;}),false);s.app.emit('focus');assert.equal(s.binding.snapshot().route,'company');assert.equal(old(()=>{calls++;}),false);assert.equal(s.binding.bindPrivateIntent()(()=>{calls++;}),true);assert.equal(calls,1);
});

test('company A/B/A and account changes invalidate old rendered private intents',()=>{
  const s=setup(),old=s.binding.bindPrivateIntent();s.set({...initial,companyId:b});s.set(initial);assert.equal(old(()=>{}),false);
  const newer=s.binding.bindPrivateIntent();s.set({...initial,userId:other});assert.equal(newer(()=>{}),false);assert.equal(s.binding.snapshot().userId,other);
});

test('loading/blocked or invalid subject snapshots never expose a private route',()=>{
  const s=setup();s.set({...initial,companyLoading:true});assert.equal(s.binding.snapshot().route,'busy');assert.equal(s.binding.snapshot().companyId,null);
  s.set({...initial,status:'blocked',error:'synthetic-private'});assert.equal(s.binding.snapshot().notice,'RESTART_REQUIRED');assert(!JSON.stringify(s.binding.snapshot()).includes('synthetic-private'));
  s.set({...initial,userId:'broken'});assert.equal(s.binding.snapshot().route,'blocked');
});

test('dispose removes subscriptions with their receiver and late callbacks cannot reactivate private UI',()=>{
  const s=setup(),callbacks=[...s.app.handlers.values()].flatMap(x=>[...x]),old=s.binding.bindPrivateIntent();s.binding.dispose();
  assert(s.app.subscriptions.every(x=>x.removed));assert.equal(s.listeners.size,0);for(const cb of callbacks)cb('active');assert.equal(s.binding.snapshot().route,'suspended');assert.equal(old(()=>{}),false);s.binding.dispose();
});

test('failed or false resume never leaves private content visible and listener errors do not block updates',()=>{
  const s=setup();s.binding.subscribe(()=>{throw Error('synthetic-private');});s.control.resume=()=>false;s.app.emit('focus');assert.equal(s.binding.snapshot().route,'suspended');
  s.control.resume=()=>{throw Error('synthetic-private');};s.app.emit('focus');assert.equal(s.binding.snapshot().route,'blocked');assert(!JSON.stringify(s.binding.snapshot()).includes('synthetic-private'));
});

test('binding composes with memory Auth controller and foreground expires an old company before rendering',async()=>{
  let now=1000,key=0;const timers=new Set<()=>void>(),app=lifecycle();
  const controller=createAuthController({provider:{signIn:async()=>({userId:user,accessToken:'synthetic-access',refreshToken:'synthetic-refresh',expiresAt:5000}),refresh:async()=>null,revoke:async()=>true},
    transport:{bindSession:async input=>({ok:true,value:{userId:input.userId,sessionKey:input.sessionKey,close:()=>{}}}),signOut:()=>{}},authorizeCompany:async()=>true,clearPrivateView:()=>undefined,createSessionKey:()=>`local-${++key}`,now:()=>now,timeoutMs:200,schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};}});
  const binding=createAuthScreenBinding(controller,app.port);assert.equal(binding.snapshot().route,'signed-out');assert(await controller.signIn('synthetic@example.invalid','synthetic-password'));assert.equal(binding.snapshot().route,'company-picker');assert(await controller.selectCompany(a));assert.equal(binding.snapshot().route,'company');
  app.emit('change','background');now=5000;const frames:string[]=[];binding.subscribe(()=>{frames.push(binding.snapshot().route);});app.emit('change','active');assert.equal(binding.snapshot().route,'signed-out');assert(!frames.includes('company'));binding.dispose();
});
