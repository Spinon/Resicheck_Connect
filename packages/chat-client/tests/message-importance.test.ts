import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessageImportanceAdapter,type MessageImportanceCommand,type MessageImportanceRpc} from '../src/message-importance.ts';
const uid='10000000-0000-4000-8000-000000000001',company='20000000-0000-4000-8000-000000000001',conversation='30000000-0000-4000-8000-000000000001',message='40000000-0000-4000-8000-000000000001';
const op=(n=1)=>'50000000-0000-4000-8000-'+String(n).padStart(12,'0'),other='60000000-0000-4000-8000-000000000001';
const raw=(important=false,revision=0)=>({company_id:company,conversation_id:conversation,message_id:message,important,revision});
const ok=(data:unknown)=>({data,error:null} as const),intent=(n=1)=>({operationId:op(n),expectedRevision:0,important:true});
const invalid={ok:false,code:'INVALID_INPUT'},unavailable={ok:false,code:'UNAVAILABLE'},uncertain={ok:false,code:'UNCERTAIN'},conflict={ok:false,code:'CONFLICT'};
function fixture(){
  let live=true;const calls:{command:MessageImportanceCommand;signal:AbortSignal}[]=[];
  const port={run:async(c:MessageImportanceCommand):ReturnType<MessageImportanceRpc>=>ok(c.name==='read_message_importance_v1'?raw():{...raw(c.params.p_important,c.params.p_expected_revision+1),operation_id:c.params.p_operation})};
  const rpc:MessageImportanceRpc=async(command,signal)=>{calls.push({command,signal});return port.run(command);};
  const options={userId:uid,sessionKey:'synthetic-message-session',companyId:company,conversationId:conversation,messageId:message,rpc,current:()=>live};
  const api=createMessageImportanceAdapter(options);return{api,port,calls,options,expire:()=>{live=false;}};
}

test('read/set bind one resource and return minimal immutable state/receipt requiring reread',async()=>{
  const f=fixture();assert.deepEqual(await f.api.read(),{ok:true,value:{companyId:company,conversationId:conversation,messageId:message,important:false,revision:0}});
  const result=await f.api.set(intent());assert.deepEqual(result,{ok:true,value:{companyId:company,conversationId:conversation,messageId:message,operationId:op(),important:true,revision:1,requiresRead:true}});
  assert(result.ok&&Object.isFrozen(result.value));assert.equal(f.calls.length,2);
  assert.deepEqual(f.calls.map(c=>c.command),[
    {name:'read_message_importance_v1',params:{p_company:company,p_conversation:conversation,p_message:message}},
    {name:'set_message_importance_v1',params:{p_company:company,p_conversation:conversation,p_message:message,p_operation:op(),p_expected_revision:0,p_important:true}},
  ]);assert(f.calls.every(c=>Object.isFrozen(c.command)&&Object.isFrozen(c.command.params)));
});

test('configuration, intent and response getters are snapshotted once; no caller authority is projected',async()=>{
  const f=fixture(),reads=new Map<string,number>(),once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);if(reads.get(key)!==1)throw Error('Reread');return value;};
  const options=Object.fromEntries(Object.entries(f.options));for(const [key,value] of Object.entries(f.options))Object.defineProperty(options,key,{get:()=>once('options-'+key,value)});
  const api=createMessageImportanceAdapter(options as unknown as typeof f.options);
  const input={get operationId(){return once('operation',op()) as string;},get expectedRevision(){return once('expected',0) as number;},get important(){return once('important',true) as boolean;},get role(){throw Error('Do not read');}};
  const response={...raw(true,1),operation_id:op()};const projected=Object.fromEntries(Object.entries(response));for(const [key,value] of Object.entries(response))Object.defineProperty(projected,key,{get:()=>once('response-'+key,value)});
  f.port.run=async()=>ok(projected);assert.equal((await api.set(input)).ok,true);assert([...reads.values()].every(n=>n===1));
});

test('invalid identifiers/revision/boolean reject before dispatch without integer coercion',async()=>{
  const f=fixture();for(const input of [{...intent(),operationId:'bad'},...[-1,0.5,2147483648,Infinity,NaN,'0',null].map(expectedRevision=>({...intent(),expectedRevision})),{...intent(),important:1}]){
    assert.deepEqual(await f.api.set(input as Parameters<typeof f.api.set>[0]),invalid);
  }
  assert.equal(f.calls.length,0);assert.throws(()=>createMessageImportanceAdapter({...f.options,messageId:'bad'}),{message:'Message action unavailable'});
});

test('read rejects foreign resource, unknown fields, impossible revision and nonboolean flags',async()=>{
  const f=fixture();for(const data of [null,[],{...raw(),company_id:other},{...raw(),conversation_id:other},{...raw(),message_id:other},{...raw(),important:'false'},
    {...raw(),revision:-1},{...raw(),revision:2147483648},{...raw(),revision:0.1},{...raw(),operation_id:op()},{...raw(),private:'diagnostic'}]){
    f.port.run=async()=>ok(data);assert.deepEqual(await f.api.read(),unavailable);
  }
});

test('set malformed/mismatched ACK is uncertain, including impossible CAS revision transition',async()=>{
  const f=fixture();for(const data of [{...raw(true,1),operation_id:other},{...raw(true,1),operation_id:op(),message_id:other},
    {...raw(false,1),operation_id:op()},{...raw(true,3),operation_id:op()},{...raw(true,1),operation_id:op(),debug:'private'}]){
    f.port.run=async()=>ok(data);assert.deepEqual(await f.api.set(intent()),uncertain);
  }
});

test('only sanitized authorized 40001 is CONFLICT; no parsing message text or auto reread/rebase',async()=>{
  const f=fixture();f.port.run=async()=>({data:null,error:{code:'40001'}});assert.deepEqual(await f.api.set(intent()),conflict);assert.equal(f.calls.length,1);
  for(const error of [{code:'P0001'},{code:'40001',message:'private'},{code:'UNAVAILABLE'},{code:'40001 ',details:'private'}]){
    f.port.run=async()=>({data:null,error});assert.deepEqual(await f.api.set(intent()),uncertain);assert.deepEqual(await f.api.read(),unavailable);
  }
  f.port.run=async()=>({data:null,error:{code:'40001'},debug:'unsanitized'});assert.deepEqual(await f.api.set(intent()),uncertain);
});

test('uncertain operation retries preserve its original payload and reject client rebasing',async()=>{
  const f=fixture();f.port.run=async()=>{throw Error('private');};assert.deepEqual(await f.api.set(intent()),uncertain);
  assert.deepEqual(await f.api.set({...intent(),expectedRevision:1}),invalid);assert.deepEqual(await f.api.set({...intent(),important:false}),invalid);assert.equal(f.calls.length,1);
  f.port.run=async c=>{assert(c.name==='set_message_importance_v1');return ok({...raw(true,1),operation_id:c.params.p_operation});};
  assert.equal((await f.api.set(intent())).ok,true);assert.deepEqual(f.calls[0].command,f.calls[1].command);
});

test('idempotent old receipt after another employee writes is never treated as current state',async()=>{
  const f=fixture();let currentImportant=false,currentRevision=0;const receipts=new Map<string,unknown>();
  f.port.run=async c=>{if(c.name==='read_message_importance_v1')return ok(raw(currentImportant,currentRevision));
    const p=c.params;if(receipts.has(p.p_operation))return ok(receipts.get(p.p_operation));
    if(p.p_expected_revision!==currentRevision)return{data:null,error:{code:'40001'}};
    currentImportant=p.p_important;currentRevision++;const receipt={...raw(currentImportant,currentRevision),operation_id:p.p_operation};receipts.set(p.p_operation,receipt);return ok(receipt);};
  assert.equal((await f.api.set(intent())).ok,true);currentImportant=false;currentRevision=2;
  const retry=await f.api.set(intent());assert(retry.ok);assert.equal(retry.value.revision,1);assert.equal(retry.value.requiresRead,true);assert.equal(f.calls.length,2);
  const current=await f.api.read();assert(current.ok);assert.equal(current.value.important,false);assert.equal(current.value.revision,2);
});

test('more than128 confirmed operations free intent admission; no-op may confirm unchanged revision at maxint',async()=>{
  const f=fixture();for(let i=1;i<=140;i++)assert.equal((await f.api.set(intent(i))).ok,true);
  f.port.run=async c=>{assert(c.name==='set_message_importance_v1');return ok({...raw(true,2147483647),operation_id:c.params.p_operation});};
  const result=await f.api.set({operationId:op(141),expectedRevision:2147483647,important:true});assert.equal(result.ok,true);
});

test('abort/close/session loss hide late result and distinguish readonly/mutation uncertainty',async()=>{
  for(const write of [false,true])for(const mode of ['abort','close','expire'] as const){
    const f=fixture();let finish!:(v:Awaited<ReturnType<MessageImportanceRpc>>)=>void;f.port.run=()=>new Promise(resolve=>{finish=resolve;});
    const controller=new AbortController(),pending=write?f.api.set(intent(),controller.signal):f.api.read(controller.signal);await Promise.resolve();
    if(mode==='abort')controller.abort();else if(mode==='close')f.api.close();else f.expire();
    if(mode!=='expire')assert.deepEqual(await pending,write?uncertain:unavailable);
    finish(ok(write?{...raw(true,1),operation_id:op()}:raw()));assert.deepEqual(await pending,write?uncertain:unavailable);assert.equal(f.calls.length,1);
  }
});

test('four uncooperative canceled calls retain I/O admission; stale 40001 after scope loss is not conflict',async()=>{
  const f=fixture(),finishers:((v:Awaited<ReturnType<MessageImportanceRpc>>)=>void)[]=[],controllers=Array.from({length:4},()=>new AbortController());
  f.port.run=()=>new Promise(resolve=>{finishers.push(resolve);});const pending=controllers.map((c,i)=>f.api.set(intent(i+1),c.signal));await Promise.resolve();controllers.forEach(c=>c.abort());
  for(const r of await Promise.all(pending))assert.deepEqual(r,uncertain);assert.deepEqual(await f.api.read(),unavailable);assert.equal(f.calls.length,4);
  finishers.forEach(done=>done({data:null,error:{code:'40001'}}));await new Promise<void>(resolve=>setImmediate(resolve));f.expire();assert.deepEqual(await f.api.set(intent()),unavailable);
});

test('late CAS refusal after lease loss stays uncertain instead of returning a reusable conflict',async()=>{
  const f=fixture();let finish!:(v:Awaited<ReturnType<MessageImportanceRpc>>)=>void;f.port.run=()=>new Promise(resolve=>{finish=resolve;});
  const pending=f.api.set(intent());await Promise.resolve();f.expire();finish({data:null,error:{code:'40001'}});assert.deepEqual(await pending,uncertain);
});
