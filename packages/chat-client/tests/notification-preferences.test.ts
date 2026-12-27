import test from 'node:test';
import assert from 'node:assert/strict';
import {createNotificationPreferencesAdapter,type NotificationPreferencesCommand,type NotificationPreferencesRpc,type NotificationPreferencesInput} from '../src/notification-preferences.ts';
const user='10000000-0000-4000-8000-000000000001',installation='20000000-0000-4000-8000-000000000001',other='30000000-0000-4000-8000-000000000001';
const op=(n=1)=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0');
const raw=()=>({installation_id:installation,privacy:1,filter:null,revision:0});
const input=(n=1):NotificationPreferencesInput=>({operationId:op(n),expectedRevision:0,privacy:2,filter:'important'});
const ok=(data:unknown)=>({data,error:null} as const),invalid={ok:false,code:'INVALID_INPUT'},unavailable={ok:false,code:'UNAVAILABLE'},uncertain={ok:false,code:'UNCERTAIN'},conflict={ok:false,code:'CONFLICT'};
function fixture(){
  let live=true;const calls:{command:NotificationPreferencesCommand;signal:AbortSignal}[]=[];
  const port={run:async(c:NotificationPreferencesCommand):ReturnType<NotificationPreferencesRpc>=>ok(c.name==='get_notification_preferences_v1'?raw():{installation_id:installation,operation_id:c.params.p_operation,privacy:c.params.p_privacy,filter:c.params.p_filter,revision:c.params.p_expected_revision+1})};
  const rpc:NotificationPreferencesRpc=async(command,signal)=>{calls.push({command,signal});return port.run(command);};
  const options={userId:user,sessionKey:'synthetic-preferences',installationId:installation,rpc,current:()=>live};
  return{api:createNotificationPreferencesAdapter(options),options,calls,port,expire:()=>{live=false;}};
}

test('load default is1/null/0 without opt-in or writes; set produces only a receipt requiring fresh load',async()=>{
  const f=fixture();assert.equal(f.calls.length,0);
  assert.deepEqual(await f.api.load(),{ok:true,value:{installationId:installation,privacy:1,filter:null,revision:0}});
  const result=await f.api.set(input());assert.deepEqual(result,{ok:true,value:{operationId:op(),acceptedRevision:1,requiresLoad:true}});assert(result.ok&&Object.isFrozen(result.value));
  assert.deepEqual(f.calls.map(c=>c.command),[
    {name:'get_notification_preferences_v1',params:{p_installation:installation}},
    {name:'set_notification_preferences_v1',params:{p_installation:installation,p_operation:op(),p_expected_revision:0,p_privacy:2,p_filter:'important'}},
  ]);assert(f.calls.every(c=>Object.isFrozen(c.command)&&Object.isFrozen(c.command.params)));
  assert(!JSON.stringify(f.calls.map(c=>c.command)).includes(user));assert(!JSON.stringify(f.calls).includes('synthetic-preferences'));
});

test('configuration/intent/response getters are captured once and arbitrary subject claims are ignored',async()=>{
  const f=fixture(),reads=new Map<string,number>(),once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);if(reads.get(key)!==1)throw Error('Reread');return value;};
  const options=Object.fromEntries(Object.entries(f.options));for(const [key,value] of Object.entries(f.options))Object.defineProperty(options,key,{get:()=>once('config-'+key,value)});
  const api=createNotificationPreferencesAdapter(options as unknown as typeof f.options);
  const desired={get operationId(){return once('op',op()) as string;},get expectedRevision(){return once('expected',0) as number;},get privacy(){return once('privacy',2) as 2;},get filter(){return once('filter','important') as 'important';},get userId(){throw Error('Never read');},get companyId(){throw Error('Never read');}};
  const response={installation_id:installation,operation_id:op(),privacy:2,filter:'important',revision:1};const captured=Object.fromEntries(Object.entries(response));
  for(const [key,value] of Object.entries(response))Object.defineProperty(captured,key,{get:()=>once('response-'+key,value)});
  f.port.run=async()=>ok(captured);assert.equal((await api.set(desired)).ok,true);assert([...reads.values()].every(n=>n===1));
});

test('mutation after set begins cannot change the captured wire payload',async()=>{
  const f=fixture(),desired={...input()};const pending=f.api.set(desired);desired.privacy=4;desired.filter=null;desired.expectedRevision=42;desired.operationId=op(99);
  assert.equal((await pending).ok,true);assert.deepEqual(f.calls[0].command,{name:'set_notification_preferences_v1',params:{p_installation:installation,p_operation:op(),p_expected_revision:0,p_privacy:2,p_filter:'important'}});
});

test('invalid IDs/bounds/filter reject before dispatch and do not coerce numeric or null values',async()=>{
  const f=fixture();for(const value of [{...input(),operationId:'bad'},...[-1,0.1,2147483648,Infinity,NaN,'0',null].map(expectedRevision=>({...input(),expectedRevision})),
    ...[0,5,1.5,'1',null].map(privacy=>({...input(),privacy})),...[undefined,'none','ALL',false].map(filter=>({...input(),filter}))])assert.deepEqual(await f.api.set(value as NotificationPreferencesInput),invalid);
  assert.equal(f.calls.length,0);assert.throws(()=>createNotificationPreferencesAdapter({...f.options,installationId:'bad'}),{message:'Notification settings unavailable'});
});

test('invalid or private reply fields never become settings, receipts or inferred defaults',async()=>{
  const f=fixture();for(const data of [null,[],{...raw(),installation_id:other},{...raw(),privacy:0},{...raw(),privacy:5},{...raw(),privacy:'1'},
    {...raw(),filter:'none'},{...raw(),revision:-1},{...raw(),revision:2147483648},{...raw(),revision:1.5},{...raw(),user_id:user},{...raw(),push_token:'private'}]){
    f.port.run=async()=>ok(data);assert.deepEqual(await f.api.load(),unavailable);
  }
  for(const data of [{...raw(),operation_id:other},{...raw(),operation_id:op(),privacy:4,filter:'important',revision:1},
    {...raw(),operation_id:op(),privacy:2,filter:'important',revision:3},{...raw(),operation_id:op(),privacy:2,filter:'important',revision:1,debug:'private'}]){
    f.port.run=async()=>ok(data);assert.deepEqual(await f.api.set(input()),uncertain);
  }
});

test('no-op receipt may retain revision0 or MAXINT and filterNULL remains unset rather than consent',async()=>{
  const f=fixture();for(const rev of [0,2147483647]){
    f.port.run=async c=>{assert(c.name==='set_notification_preferences_v1');return ok({...raw(),operation_id:c.params.p_operation,revision:rev});};
    assert.deepEqual(await f.api.set({operationId:op(rev+1),expectedRevision:rev,privacy:1,filter:null}),{ok:true,value:{operationId:op(rev+1),acceptedRevision:rev,requiresLoad:true}});
  }
});

test('retry returns original receipt after another change; only a separate load returns current preferences',async()=>{
  const f=fixture();let privacy=1,filter:null|'all'|'important'=null,revision=0;const receipts=new Map<string,unknown>();
  f.port.run=async c=>{if(c.name==='get_notification_preferences_v1')return ok({installation_id:installation,privacy,filter,revision});const p=c.params;
    if(receipts.has(p.p_operation))return ok(receipts.get(p.p_operation));if(p.p_expected_revision!==revision)return{data:null,error:{code:'40001'}};
    if(privacy!==p.p_privacy||filter!==p.p_filter)revision++;privacy=p.p_privacy;filter=p.p_filter;
    const receipt={installation_id:installation,operation_id:p.p_operation,privacy,filter,revision};receipts.set(p.p_operation,receipt);return ok(receipt);};
  assert.equal((await f.api.set(input())).ok,true);privacy=4;filter='all';revision=2;
  assert.deepEqual(await f.api.set(input()),{ok:true,value:{operationId:op(),acceptedRevision:1,requiresLoad:true}});assert.equal(f.calls.length,2);
  assert.deepEqual(await f.api.load(),{ok:true,value:{installationId:installation,privacy:4,filter:'all',revision:2}});assert.equal(f.calls.length,3);
});

test('sanitized authorized CAS conflict differs from unknown mutation and readonly unavailability',async()=>{
  const f=fixture();f.port.run=async()=>({data:null,error:{code:'40001'}});assert.deepEqual(await f.api.set(input()),conflict);assert.deepEqual(await f.api.load(),unavailable);
  for(const error of [{code:'P0001'},{code:'40001',details:'private'},{code:'RATE_LIMITED'}]){f.port.run=async()=>({data:null,error});assert.deepEqual(await f.api.set(input()),uncertain);}
  f.port.run=async()=>{throw Error('Private diagnostic');};assert.deepEqual(await f.api.set(input()),uncertain);assert.deepEqual(await f.api.load(),unavailable);
});

test('uncertain intention cannot change its operation payload, while confirmed history does not exhaust admission',async()=>{
  const f=fixture(),normal=f.port.run;f.port.run=async()=>{throw Error('Unknown outcome');};assert.deepEqual(await f.api.set(input()),uncertain);
  assert.deepEqual(await f.api.set({...input(),privacy:3}),invalid);assert.deepEqual(await f.api.set({...input(),expectedRevision:1}),invalid);assert.equal(f.calls.length,1);
  f.port.run=normal;assert.equal((await f.api.set(input())).ok,true);for(let i=2;i<=140;i++)assert.equal((await f.api.set(input(i))).ok,true);
});

test('abort/close/lease loss suppress late settings and receipts and never dispatch a newer subject',async()=>{
  for(const write of [false,true])for(const mode of ['abort','close','expire'] as const){
    const f=fixture();let finish!:(v:Awaited<ReturnType<NotificationPreferencesRpc>>)=>void;f.port.run=()=>new Promise(resolve=>{finish=resolve;});
    const controller=new AbortController(),pending=write?f.api.set(input(),controller.signal):f.api.load(controller.signal);await Promise.resolve();
    if(mode==='abort')controller.abort();else if(mode==='close')f.api.close();else f.expire();
    if(mode!=='expire')assert.deepEqual(await pending,write?uncertain:unavailable);
    finish(ok(write?{...raw(),operation_id:op(),privacy:2,filter:'important',revision:1}:raw()));assert.deepEqual(await pending,write?uncertain:unavailable);assert.equal(f.calls.length,1);
  }
});

test('preabort makes no call and four abandoned live ports retain bounded admission',async()=>{
  const f=fixture(),pre=new AbortController();pre.abort();assert.deepEqual(await f.api.set(input(),pre.signal),unavailable);assert.equal(f.calls.length,0);
  const controllers=Array.from({length:4},()=>new AbortController()),finishers:((v:Awaited<ReturnType<NotificationPreferencesRpc>>)=>void)[]=[];
  f.port.run=()=>new Promise(resolve=>{finishers.push(resolve);});const pending=controllers.map(c=>f.api.load(c.signal));await Promise.resolve();controllers.forEach(c=>c.abort());
  for(const r of await Promise.all(pending))assert.deepEqual(r,unavailable);assert.deepEqual(await f.api.load(),unavailable);assert.equal(f.calls.length,4);
  finishers.forEach(done=>done(ok(raw())));await new Promise<void>(resolve=>setImmediate(resolve));f.api.close();
});
