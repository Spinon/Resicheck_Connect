import test from 'node:test';import assert from 'node:assert/strict';
import {createPatientCompanyReader,type PatientCompanyRpc} from '../src/patient-company-entry.ts';
const co='7a000000-0000-4000-8000-000000000001',other='7a000000-0000-4000-8000-000000000002',raw={company_id:co,name:'Clínica fictícia',address:'Endereço fictício',phone:'Telefone fictício'},flush=()=>new Promise<void>(r=>setImmediate(r));
function setup(rpc:PatientCompanyRpc=async()=>({data:raw,error:null})){
 let valid=true;const timers=new Set<()=>void>(),f=createPatientCompanyReader({rpc,current:()=>valid,schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:1000});return{f,valid:(v:boolean)=>{valid=v;},timeout:()=>{for(const fn of [...timers])fn();}};
}
test('minimal frozen public DTO and captured company routing only',async()=>{
 let args:unknown[]=[];const x=setup(async(...a)=>{args=a;return{data:raw,error:null};});const result=await x.f.read(co);assert.deepEqual(result,{ok:true,value:{companyId:co,name:raw.name,address:raw.address,phone:raw.phone}});assert.equal(args.length,2);assert.equal(args[0],co);assert(args[1] instanceof AbortSignal);assert(Object.isFrozen(result));if(result.ok)assert(Object.isFrozen(result.value));x.f.close();
});
test('invalid company input and pre-aborted requests do not dispatch',async()=>{
 let calls=0;const x=setup(async()=>{calls++;return{data:raw,error:null};});for(const value of ['',co.toUpperCase(),'not-a-company',null])assert.deepEqual(await x.f.read(value as string),{ok:false,code:'INVALID_INPUT'});const ac=new AbortController();ac.abort();assert.deepEqual(await x.f.read(co,ac.signal),{ok:false,code:'UNAVAILABLE'});assert.equal(calls,0);x.f.close();
});
test('strict projection rejects foreign scope, extra private keys and invalid Unicode',async()=>{
 for(const data of [null,[],{...raw,company_id:other},{...raw,cnpj:'private'},{...raw,[Symbol('private')]:true},{...raw,name:''},{...raw,name:'\ud800'},{...raw,address:'x'.repeat(501)},{...raw,phone:'bad\nphone'}]){const x=setup(async()=>({data,error:null}));assert.deepEqual(await x.f.read(co),{ok:false,code:'UNAVAILABLE'});x.f.close();}
});
test('getters are captured once and validity is rechecked after decoding',async()=>{
 let reads=0;const x=setup(async()=>({data:{...raw,get name(){reads++;return reads===1?'Clínica fictícia':'mutated';}},error:null}));const r=await x.f.read(co);assert(r.ok);assert.equal(r.value.name,raw.name);assert.equal(reads,1);x.f.close();
 let y:ReturnType<typeof setup>;y=setup(async()=>({data:{...raw,get name(){y.valid(false);return raw.name;}},error:null}));assert.deepEqual(await y.f.read(co),{ok:false,code:'UNAVAILABLE'});y.f.close();
});
test('generic failures never expose RPC error or thrown details',async()=>{
 for(const rpc of [async()=>({data:null,error:{code:'PRIVATE_DETAIL'}}),async()=>{throw Error('PRIVATE_DETAIL');}]){const x=setup(rpc);assert.equal(JSON.stringify(await x.f.read(co)),'{"ok":false,"code":"UNAVAILABLE"}');x.f.close();}
});
test('timeout does not admit overlapping noncooperative reads or automatic retry',async()=>{
 let settle!:(v:{data:unknown;error:null})=>void,calls=0;const x=setup(()=>{calls++;return new Promise(r=>{settle=r;});});const p=x.f.read(co);await flush();x.timeout();assert.deepEqual(await p,{ok:false,code:'UNAVAILABLE'});assert.deepEqual(await x.f.read(other),{ok:false,code:'UNAVAILABLE'});assert.equal(calls,1);settle({data:raw,error:null});await flush();assert.equal(calls,1);x.f.close();
});
test('closed or invalidated session cannot resurrect a company after late response',async()=>{
 for(const kind of ['close','invalidate']){let settle!:(v:{data:unknown;error:null})=>void,calls=0;const x=setup(()=>{calls++;return new Promise(r=>{settle=r;});});const p=x.f.read(co);await flush();if(kind==='close')x.f.close();else{x.valid(false);assert.deepEqual(await x.f.read(co),{ok:false,code:'UNAVAILABLE'});x.valid(true);}settle({data:raw,error:null});assert.deepEqual(await p,{ok:false,code:'UNAVAILABLE'});assert.deepEqual(await x.f.read(co),{ok:false,code:'UNAVAILABLE'});assert.equal(calls,1);x.f.close();}
});
test('external abort and broken scheduler fail safely without leaking the late value',async()=>{
 let settle!:(v:{data:unknown;error:null})=>void;const x=setup(()=>new Promise(r=>{settle=r;})),ac=new AbortController(),p=x.f.read(co,ac.signal);await flush();ac.abort();assert.deepEqual(await p,{ok:false,code:'UNAVAILABLE'});settle({data:raw,error:null});await flush();x.f.close();
 let calls=0;const y=createPatientCompanyReader({rpc:async()=>{calls++;return{data:raw,error:null};},current:()=>true,schedule:()=>{throw Error('PRIVATE');},timeoutMs:1000});assert.deepEqual(await y.read(co),{ok:false,code:'UNAVAILABLE'});assert.equal(calls,0);y.close();
});
