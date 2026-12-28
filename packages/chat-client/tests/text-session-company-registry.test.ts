import test from 'node:test';
import assert from 'node:assert/strict';
import {createTextSessionChannel} from '../src/text-session-channel.ts';
import type {CompanyRegistryCommand} from '../src/company-registry-rpc.ts';
const user='00000000-0000-4000-8000-000000000001',request='00000000-0000-4000-8000-000000000002',op='00000000-0000-4000-8000-000000000003';
const origin='https://abcdefghijklmnopqrst.supabase.co',read:CompanyRegistryCommand={name:'my_company_registry_check',params:{p_request:request}};
function setup(enabled=false){
 const calls:{url:string;init:RequestInit}[]=[],timers=new Map<()=>void,number>();let clock=1000,reply=async()=>Response.json({request_id:request,state:'pending'});
 const channel=createTextSessionChannel({projectUrl:origin,publishableKey:'sb_publishable_synthetic',enableCompanyRegistry:enabled,now:()=>clock,timeoutMs:100,schedule:(fn,ms)=>{timers.set(fn,ms);return()=>{timers.delete(fn);};},fetch:async(url,init)=>{calls.push({url:String(url),init:init!});return String(url).endsWith('/auth/v1/user')?Response.json({id:user,role:'authenticated'}):reply();}});
 const bind=async(key='first')=>{const r=await channel.bindSession({userId:user,sessionKey:key,accessToken:'synthetic.'+key,expiresAt:5000});assert(r.ok);return r.value;};
 return{channel,calls,timers,bind,setReply:(r:typeof reply)=>{reply=r;},expire:()=>{clock=5000;}};
}
const signal=()=>new AbortController().signal;
test('registry capability absent by default, no additional Auth or business calls',async()=>{const f=setup(),l=await f.bind();assert.equal(l.companyRegistry,undefined);assert.equal(f.calls.length,1);f.channel.signOut();assert.equal(f.timers.size,0);});
test('registry opt-in uses one verified session and exactly public IDs-only routes',async()=>{
 const f=setup(true),l=await f.bind();assert(l.companyRegistry);
 for(const command of [read,{name:'request_company_registry_check',params:{p_request:request,p_operation:op}},{name:'finalize_registry_company',params:{p_request:request,p_proof:user,p_operation:op}}]as CompanyRegistryCommand[]){assert.equal((await l.companyRegistry(command,signal())).error,null);const c=f.calls.at(-1)!;assert.equal(c.url,origin+'/rest/v1/rpc/'+command.name);assert.deepEqual(JSON.parse(String(c.init.body)),command.params);assert.equal((c.init.headers as Record<string,string>).Authorization,'Bearer synthetic.first');assert.equal((c.init.headers as Record<string,string>)['Content-Profile'],'public');}
 assert.equal(f.calls.filter(c=>c.url.endsWith('/auth/v1/user')).length,1);f.channel.signOut();
});
test('registry rejects role, subject, source, result and extra command keys before I/O',async()=>{
 const f=setup(true),l=await f.bind();assert(l.companyRegistry);
 for(const extra of [{role:'admin'},{p_subject:user},{source_url:'https://elsewhere.invalid'},{valid:true},{p_request:'A'+request.slice(1)}]){
 const before=f.calls.length;await assert.rejects(l.companyRegistry({...read,params:{...read.params,...extra}}as unknown as CompanyRegistryCommand,signal()));assert.equal(f.calls.length,before);}
 await assert.rejects(l.companyRegistry({...read,source:'fixture'}as unknown as CompanyRegistryCommand,signal()));assert.equal(f.calls.length,1);f.channel.signOut();
});
test('captured capability cannot borrow replacement lease, stale close or expired token',async()=>{
 const f=setup(true),a=await f.bind(),b=await f.bind('second');assert(a.companyRegistry&&b.companyRegistry);a.close();const n=f.calls.length;assert.equal((await a.companyRegistry(read,signal())).error?.code,'42501');assert.equal(f.calls.length,n);assert.equal((await b.companyRegistry(read,signal())).error,null);f.expire();const after=f.calls.length;assert.equal((await b.companyRegistry(read,signal())).error?.code,'42501');assert.equal(f.calls.length,after);f.channel.signOut();assert.equal(f.timers.size,0);
});
test('registry closes in-flight request and suppresses its late response',async()=>{
 const f=setup(true);let resolve!:(r:Response)=>void,started!:()=>void;const ready=new Promise<void>(r=>{started=r;});f.setReply(()=>{started();return new Promise<Response>(r=>{resolve=r;});});const l=await f.bind();assert(l.companyRegistry);const p=l.companyRegistry(read,signal());await ready;l.close();assert(f.calls.at(-1)!.init.signal?.aborted);resolve(Response.json({request_id:request,state:'pending'}));assert.equal((await p).error?.code,'42501');assert.equal(f.timers.size,0);
});
test('caller cancellation and sanitized denial do not expose backend diagnostics',async()=>{
 const f=setup(true),l=await f.bind();assert(l.companyRegistry);const a=new AbortController();a.abort();await assert.rejects(l.companyRegistry(read,a.signal));assert.equal(f.calls.length,1);
 f.setReply(async()=>Response.json({code:'42501',message:'Private source dump',details:'hidden'},{status:400}));assert.deepEqual(await l.companyRegistry(read,signal()),{data:null,error:{code:'42501'}});assert.equal((await l.companyRegistry(read,signal())).error?.code,'42501');f.channel.signOut();assert.equal(f.timers.size,0);
});
test('auth subject mismatch refuses registry lease entirely',async()=>{
 const f=createTextSessionChannel({projectUrl:origin,publishableKey:'sb_publishable_synthetic',enableCompanyRegistry:true,fetch:async()=>Response.json({id:request,role:'authenticated'}),now:()=>1000,timeoutMs:100,schedule:()=>()=>{}});assert.deepEqual(await f.bindSession({userId:user,sessionKey:'one',accessToken:'fixture.one',expiresAt:5000}),{ok:false});f.signOut();
});

test('registry response is bounded to 4096 bytes independently of other transport surfaces',async()=>{const f=setup(true),l=await f.bind();assert(l.companyRegistry);f.setReply(async()=>Response.json({request_id:request,state:'pending',private:'x'.repeat(5000)}));await assert.rejects(l.companyRegistry(read,signal()),/^Error: Text channel unavailable$/);f.channel.signOut();assert.equal(f.timers.size,0);});
