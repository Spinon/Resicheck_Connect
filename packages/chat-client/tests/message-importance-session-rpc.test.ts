import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionRpcTransport} from '../src/session-rpc.ts';
import {createMessageImportanceAdapter,type MessageImportanceCommand} from '../src/message-importance.ts';
const projectUrl='https://abcdefghijklmnopqrst.supabase.co',publishableKey='sb_publishable_synthetic';
const user='10000000-0000-4000-8000-000000000001',otherUser='10000000-0000-4000-8000-000000000002',company='20000000-0000-4000-8000-000000000001',conversation='30000000-0000-4000-8000-000000000001',message='40000000-0000-4000-8000-000000000001',operation='50000000-0000-4000-8000-000000000001';
const resource={p_company:company,p_conversation:conversation,p_message:message};
const read:MessageImportanceCommand={name:'read_message_importance_v1',params:resource};
const set:MessageImportanceCommand={name:'set_message_importance_v1',params:{...resource,p_operation:operation,p_expected_revision:0,p_important:true}};
const row=()=>({company_id:company,conversation_id:conversation,message_id:message,important:false,revision:0});
const ack=()=>({...row(),important:true,revision:1,operation_id:operation});
const signal=()=>new AbortController().signal;
function setup(){
  const calls:{url:string;init:RequestInit}[]=[],timers=new Set<{fn:()=>void;ms:number}>();let now=1000,authUser=user;
  const port={run:async(url:string):Promise<Response>=>Response.json(url.endsWith('/set_message_importance_v1')?ack():row())};
  const transport=createSessionRpcTransport({projectUrl,publishableKey,now:()=>now,timeoutMs:200,maxPending:1,
    schedule:(fn,ms)=>{const job={fn,ms};timers.add(job);return()=>{timers.delete(job);};},
    fetch:async(url,init)=>{calls.push({url:String(url),init:init!});return String(url).endsWith('/auth/v1/user')?Response.json({id:authUser,role:'authenticated'}):port.run(String(url));}});
  const bind=async(id=user)=>{authUser=id;const result=await transport.bindSession({userId:id,sessionKey:'synthetic-'+id,accessToken:'synthetic.jwt.'+id,expiresAt:5000});assert(result.ok);return result.value;};
  return{calls,port,transport,bind,advance:(n:number)=>{now=n;},fire:(ms:number)=>{for(const timer of [...timers])if(timer.ms===ms)timer.fn();}};
}

test('importance read/CAS use fixed projected public POSTs under the verified captured bearer',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [read,set]){
    const params={...command.params,get role(){throw Error('Never read authority');},get userId(){throw Error('Never read subject');}};
    await lease.messageImportance({name:command.name,params} as MessageImportanceCommand,signal());
    const call=s.calls.at(-1)!,headers=new Headers(call.init.headers);
    assert.equal(call.url,projectUrl+'/rest/v1/rpc/'+command.name);assert.deepEqual(JSON.parse(String(call.init.body)),command.params);assert.equal(call.init.method,'POST');
    assert.equal(headers.get('Authorization'),'Bearer synthetic.jwt.'+user);assert.equal(headers.get('apikey'),publishableKey);
    assert.equal(headers.get('Content-Profile'),'public');assert.equal(headers.get('Accept-Profile'),'public');assert.equal(call.init.redirect,'error');assert.equal(call.init.credentials,'omit');
  }
  lease.close();
});

test('unknown/legacy paths and malformed IDs/revision/boolean reject before fetch',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [{name:'set_message_important',params:set.params},{name:'../set_message_importance_v1',params:set.params},
    {name:'private.read_message_importance_v1',params:read.params},{name:'read_message_importance_v1',params:{...resource,p_message:'bad'}},
    ...[-1,0.1,2147483648,Infinity,NaN,'0',null].map(p_expected_revision=>({name:'set_message_importance_v1',params:{...set.params,p_expected_revision}})),
    {name:'set_message_importance_v1',params:{...set.params,p_important:1}},{name:'set_message_importance_v1',params:{...set.params,p_operation:'bad'}}]){
    await assert.rejects(lease.messageImportance(command as MessageImportanceCommand,signal()),{message:'Session transport unavailable'});
  }
  assert.equal(s.calls.length,1);lease.close();
});

test('name/params/getters are captured once and cannot alter endpoint after validation',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [read,set]){
    const reads=new Map<string,number>(),once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);return reads.get(key)===1?value:'../untrusted';};
    const params=Object.fromEntries(Object.entries(command.params));for(const [key,value] of Object.entries(command.params))Object.defineProperty(params,key,{get:()=>once(key,value)});
    const mutable={get name(){return once('name',command.name);},get params(){return once('params',params);}};
    await lease.messageImportance(mutable as MessageImportanceCommand,signal());assert.equal(s.calls.at(-1)!.url,projectUrl+'/rest/v1/rpc/'+command.name);
    assert.deepEqual(JSON.parse(String(s.calls.at(-1)!.init.body)),command.params);assert([...reads.values()].every(n=>n===1));
  }
  lease.close();
});

test('authorized HTTP CAS40001 is sanitized for CONFLICT; generic refusals remain uncertain after set',async()=>{
  const s=setup(),lease=await s.bind(),adapter=createMessageImportanceAdapter({userId:user,sessionKey:lease.sessionKey,companyId:company,conversationId:conversation,messageId:message,rpc:lease.messageImportance,current:()=>true});
  s.port.run=async()=>Response.json({code:'40001',message:'private diagnostic',details:'private',hint:'private'},{status:409});
  assert.deepEqual(await lease.messageImportance(set,signal()),{data:null,error:{code:'40001'}});
  assert.deepEqual(await adapter.set({operationId:operation,expectedRevision:0,important:true}),{ok:false,code:'CONFLICT'});
  assert.deepEqual(await adapter.read(),{ok:false,code:'UNAVAILABLE'});
  s.port.run=async()=>Response.json({code:'P0001',message:'private'},{status:400});assert.deepEqual(await adapter.set({operationId:operation,expectedRevision:0,important:true}),{ok:false,code:'UNCERTAIN'});
  assert(!s.calls.some(c=>c.url.endsWith('/set_message_important')));adapter.close();lease.close();
});

test('rebind/logout/expiry never dispatch old resources with a newer account bearer',async()=>{
  const s=setup(),old=await s.bind(),next=await s.bind(otherUser),before=s.calls.length;
  assert.deepEqual(await old.messageImportance(set,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before);old.close();await next.messageImportance(read,signal());
  assert.equal(new Headers(s.calls.at(-1)!.init.headers).get('Authorization'),'Bearer synthetic.jwt.'+otherUser);
  s.advance(5000);assert.deepEqual(await next.messageImportance(read,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before+1);
});

test('abort/timeout/logout/expiry suppress late ACK; read unavailable versus set uncertain',async()=>{
  for(const write of [false,true])for(const mode of ['abort','timeout','logout','expiry'] as const){
    const s=setup(),lease=await s.bind();let finish!:(r:Response)=>void;s.port.run=()=>new Promise(resolve=>{finish=resolve;});
    const adapter=createMessageImportanceAdapter({userId:user,sessionKey:lease.sessionKey,companyId:company,conversationId:conversation,messageId:message,rpc:lease.messageImportance,current:()=>true}),controller=new AbortController();
    const pending=write?adapter.set({operationId:operation,expectedRevision:0,important:true},controller.signal):adapter.read(controller.signal);await Promise.resolve();
    if(mode==='abort')controller.abort();else if(mode==='timeout')s.fire(200);else if(mode==='logout')s.transport.signOut();else{s.advance(5000);s.fire(4000);}
    assert.deepEqual(await pending,{ok:false,code:write?'UNCERTAIN':'UNAVAILABLE'});finish(Response.json(write?ack():row()));assert.equal(s.calls.length,2);adapter.close();lease.close();
  }
});

test('physical4KiB/JSON/MIME/redirect guards discard diagnostics and cannot turn a lost set into conflict',async()=>{
  for(const response of [()=>new Response(' '.repeat(4097),{headers:{'content-type':'application/json','content-length':'2'}}),
    ()=>new Response('bad-json',{headers:{'content-type':'application/json'}}),()=>new Response('private',{headers:{'content-type':'text/plain'}}),
    ()=>Response.json({code:'40001',message:'private'},{status:500}),()=>{const r=Response.json(row());Object.defineProperty(r,'redirected',{value:true});return r;}]){
    const s=setup(),lease=await s.bind();s.port.run=async()=>response();
    const adapter=createMessageImportanceAdapter({userId:user,sessionKey:lease.sessionKey,companyId:company,conversationId:conversation,messageId:message,rpc:lease.messageImportance,current:()=>true});
    assert.deepEqual(await adapter.read(),{ok:false,code:'UNAVAILABLE'});assert.deepEqual(await adapter.set({operationId:operation,expectedRevision:0,important:true}),{ok:false,code:'UNCERTAIN'});
    assert.equal(s.calls.length,3);adapter.close();lease.close();
  }
});

test('importance shares the existing pending budget with other lease RPCs; preabort/403 stop dispatch',async()=>{
  const s=setup(),lease=await s.bind();let finish!:(r:Response)=>void;s.port.run=()=>new Promise(resolve=>{finish=resolve;});
  const occupied=lease.staffEmployer(signal());await Promise.resolve();await assert.rejects(lease.messageImportance(read,signal()),{message:'Session transport unavailable'});assert.equal(s.calls.length,2);
  finish(Response.json({state:'none'}));await occupied;
  const pre=new AbortController();pre.abort();await assert.rejects(lease.messageImportance(set,pre.signal),{message:'Session transport unavailable'});assert.equal(s.calls.length,2);
  s.port.run=async()=>Response.json({code:'40001',message:'private'},{status:403});assert.deepEqual(await lease.messageImportance(set,signal()),{data:null,error:{code:'42501'}});
  assert.deepEqual(await lease.messageImportance(read,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,3);
});
