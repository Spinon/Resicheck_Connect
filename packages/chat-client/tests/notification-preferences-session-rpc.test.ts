import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionRpcTransport} from '../src/session-rpc.ts';
import {createNotificationPreferencesAdapter,type NotificationPreferencesCommand} from '../src/notification-preferences.ts';
const projectUrl='https://abcdefghijklmnopqrst.supabase.co',publishableKey='sb_publishable_synthetic';
const user='10000000-0000-4000-8000-000000000001',otherUser='10000000-0000-4000-8000-000000000002',installation='20000000-0000-4000-8000-000000000001',operation='30000000-0000-4000-8000-000000000001';
const get:NotificationPreferencesCommand={name:'get_notification_preferences_v1',params:{p_installation:installation}};
const set:NotificationPreferencesCommand={name:'set_notification_preferences_v1',params:{p_installation:installation,p_operation:operation,p_expected_revision:0,p_privacy:2,p_filter:'important'}};
const defaults=()=>({installation_id:installation,privacy:1,filter:null,revision:0});
const ack=()=>({installation_id:installation,operation_id:operation,privacy:2,filter:'important',revision:1});
const signal=()=>new AbortController().signal;
function setup(){
  const calls:{url:string;init:RequestInit}[]=[],timers=new Set<{fn:()=>void;ms:number}>();let now=1000,authUser=user;
  const port={run:async(url:string,_init:RequestInit):Promise<Response>=>Response.json(url.endsWith('/set_notification_preferences_v1')?ack():defaults())};
  const transport=createSessionRpcTransport({projectUrl,publishableKey,now:()=>now,timeoutMs:200,maxPending:1,
    schedule:(fn,ms)=>{const job={fn,ms};timers.add(job);return()=>{timers.delete(job);};},
    fetch:async(url,init)=>{calls.push({url:String(url),init:init!});return String(url).endsWith('/auth/v1/user')?Response.json({id:authUser,role:'authenticated'}):port.run(String(url),init!);}});
  const bind=async(id=user)=>{authUser=id;const result=await transport.bindSession({userId:id,sessionKey:'synthetic-'+id,accessToken:'synthetic.jwt.'+id,expiresAt:5000});assert(result.ok);return result.value;};
  return{calls,port,transport,bind,advance:(n:number)=>{now=n;},fire:(ms:number)=>{for(const timer of [...timers])if(timer.ms===ms)timer.fn();}};
}
function adapter(lease:Awaited<ReturnType<ReturnType<typeof setup>['bind']>>){return createNotificationPreferencesAdapter({userId:lease.userId,sessionKey:lease.sessionKey,installationId:installation,rpc:lease.notificationPreferences,current:()=>true});}
const desired={operationId:operation,expectedRevision:0,privacy:2 as const,filter:'important' as const};

test('fixed public POST preferences surface uses verified bearer and no subject selector',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [get,set]){
    const params={...command.params,get userId(){throw Error('Never read subject');},get companyId(){throw Error('Never read company');},get deviceProof(){throw Error('Not a device proof');}};
    await lease.notificationPreferences({name:command.name,params} as NotificationPreferencesCommand,signal());const call=s.calls.at(-1)!,headers=new Headers(call.init.headers);
    assert.equal(call.url,projectUrl+'/rest/v1/rpc/'+command.name);assert.equal(call.init.method,'POST');assert.deepEqual(JSON.parse(String(call.init.body)),command.params);
    assert.equal(headers.get('Authorization'),'Bearer synthetic.jwt.'+user);assert.equal(headers.get('apikey'),publishableKey);assert.equal(headers.get('Content-Profile'),'public');assert.equal(headers.get('Accept-Profile'),'public');
    assert.equal(call.init.redirect,'error');assert.equal(call.init.credentials,'omit');assert.equal(call.init.cache,'no-store');
  }
  lease.close();
});

test('paths and wire bounds fail before fetch instead of coercing a caller value',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [{name:'../get_notification_preferences_v1',params:get.params},{name:'private.set_notification_preferences_v1',params:set.params},
    {name:'get_notification_preferences_v1',params:{p_installation:'bad'}},{name:'set_notification_preferences_v1',params:{...set.params,p_operation:'bad'}},
    ...[-1,0.1,2147483648,NaN,Infinity,'0',null].map(p_expected_revision=>({name:'set_notification_preferences_v1',params:{...set.params,p_expected_revision}})),
    ...[0,5,1.5,'1',null].map(p_privacy=>({name:'set_notification_preferences_v1',params:{...set.params,p_privacy}})),
    ...['none',undefined,false].map(p_filter=>({name:'set_notification_preferences_v1',params:{...set.params,p_filter}}))]){
    await assert.rejects(lease.notificationPreferences(command as NotificationPreferencesCommand,signal()),{message:'Session transport unavailable'});
  }
  assert.equal(s.calls.length,1);lease.close();
});

test('name/params primitive getters are captured once before validating and serializing',async()=>{
  const s=setup(),lease=await s.bind();
  for(const command of [get,set]){
    const reads=new Map<string,number>(),once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);return reads.get(key)===1?value:'../untrusted';};
    const params=Object.fromEntries(Object.entries(command.params));for(const [key,value] of Object.entries(command.params))Object.defineProperty(params,key,{get:()=>once(key,value)});
    const mutable={get name(){return once('name',command.name);},get params(){return once('params',params);}};
    await lease.notificationPreferences(mutable as NotificationPreferencesCommand,signal());assert.equal(s.calls.at(-1)!.url,projectUrl+'/rest/v1/rpc/'+command.name);assert.deepEqual(JSON.parse(String(s.calls.at(-1)!.init.body)),command.params);assert([...reads.values()].every(n=>n===1));
  }
  lease.close();
});

test('rebinding/signout/expiry cannot send a held lease under the newer subject',async()=>{
  const s=setup(),old=await s.bind(),next=await s.bind(otherUser),before=s.calls.length;
  assert.deepEqual(await old.notificationPreferences(set,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before);old.close();await next.notificationPreferences(get,signal());
  assert.equal(new Headers(s.calls.at(-1)!.init.headers).get('Authorization'),'Bearer synthetic.jwt.'+otherUser);
  s.advance(5000);assert.deepEqual(await next.notificationPreferences(get,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before+1);s.transport.signOut();
});

test('abort/timeout/logout/expiry discard late HTTP; load unavailable differs from mutation uncertain',async()=>{
  for(const write of [false,true])for(const mode of ['abort','timeout','logout','expiry'] as const){
    const s=setup(),lease=await s.bind(),api=adapter(lease);let finish!:(r:Response)=>void;s.port.run=()=>new Promise(resolve=>{finish=resolve;});
    const controller=new AbortController(),pending=write?api.set(desired,controller.signal):api.load(controller.signal);await Promise.resolve();
    if(mode==='abort')controller.abort();else if(mode==='timeout')s.fire(200);else if(mode==='logout')s.transport.signOut();else{s.advance(5000);s.fire(4000);}
    assert.deepEqual(await pending,{ok:false,code:write?'UNCERTAIN':'UNAVAILABLE'});finish(Response.json(write?ack():defaults()));assert.equal(s.calls.length,2);api.close();lease.close();
  }
});

test('private server errors become sanitized CAS conflict only on valid authorized error response',async()=>{
  const s=setup(),lease=await s.bind(),api=adapter(lease);s.port.run=async()=>Response.json({code:'40001',message:'private',details:'private'},{status:409});
  assert.deepEqual(await lease.notificationPreferences(set,signal()),{data:null,error:{code:'40001'}});assert.deepEqual(await api.set(desired),{ok:false,code:'CONFLICT'});assert.deepEqual(await api.load(),{ok:false,code:'UNAVAILABLE'});
  s.port.run=async()=>Response.json({code:'40001',message:'private'},{status:500});assert.deepEqual(await api.set(desired),{ok:false,code:'UNCERTAIN'});api.close();lease.close();
});

test('physical4KiB/MIME/JSON/redirect/DTO limits never infer preferences defaults on failure',async()=>{
  for(const response of [()=>new Response(' '.repeat(4097),{headers:{'content-type':'application/json','content-length':'2'}}),
    ()=>new Response('bad-json',{headers:{'content-type':'application/json'}}),()=>new Response('private',{headers:{'content-type':'text/plain'}}),
    ()=>{const r=Response.json(defaults());Object.defineProperty(r,'redirected',{value:true});return r;},()=>Response.json({...defaults(),push_token:'private'})]){
    const s=setup(),lease=await s.bind(),api=adapter(lease);s.port.run=async()=>response();assert.deepEqual(await api.load(),{ok:false,code:'UNAVAILABLE'});assert.deepEqual(await api.set(desired),{ok:false,code:'UNCERTAIN'});api.close();lease.close();
  }
});

test('HTTP idempotent stale ACK is separate from fresh load and never silently reapplies older settings',async()=>{
  const s=setup(),lease=await s.bind(),api=adapter(lease);let privacy=1,filter:null|'all'|'important'=null,revision=0;let original:unknown=null;
  s.port.run=async(url,init)=>{if(url.endsWith('/get_notification_preferences_v1'))return Response.json({installation_id:installation,privacy,filter,revision});
    if(original)return Response.json(original);const params=JSON.parse(String(init.body));privacy=params.p_privacy;filter=params.p_filter;revision=1;original={installation_id:installation,operation_id:operation,privacy,filter,revision};return Response.json(original);};
  assert.deepEqual(await api.load(),{ok:true,value:{installationId:installation,privacy:1,filter:null,revision:0}});assert.equal((await api.set(desired)).ok,true);privacy=4;filter='all';revision=2;
  assert.deepEqual(await api.set(desired),{ok:true,value:{operationId:operation,acceptedRevision:1,requiresLoad:true}});assert.equal(s.calls.length,4);
  assert.deepEqual(await api.load(),{ok:true,value:{installationId:installation,privacy:4,filter:'all',revision:2}});assert.equal(s.calls.length,5);api.close();lease.close();
});

test('preferences share pending admission with other RPCs and 403 invalidates the complete lease',async()=>{
  const s=setup(),lease=await s.bind();let finish!:(r:Response)=>void;s.port.run=()=>new Promise(resolve=>{finish=resolve;});const held=lease.staffEmployer(signal());await Promise.resolve();
  await assert.rejects(lease.notificationPreferences(get,signal()),{message:'Session transport unavailable'});assert.equal(s.calls.length,2);finish(Response.json({state:'none'}));await held;
  const pre=new AbortController();pre.abort();await assert.rejects(lease.notificationPreferences(set,pre.signal),{message:'Session transport unavailable'});assert.equal(s.calls.length,2);
  s.port.run=async()=>Response.json({code:'40001',message:'private'},{status:403});assert.deepEqual(await lease.notificationPreferences(set,signal()),{data:null,error:{code:'42501'}});
  assert.deepEqual(await lease.messageImportance({name:'read_message_importance_v1',params:{p_company:installation,p_conversation:installation,p_message:installation}},signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,3);
});
