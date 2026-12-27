import test from 'node:test';
import assert from 'node:assert/strict';
import {createPersistentNotificationPreferencesHost} from '../src/persistent-notification-preferences-host.ts';
import type {NotificationPreferencesRpc,NotificationPreferencesCommand,NotificationPrivacy,NotificationFilter} from '../../../packages/chat-client/src/notification-preferences.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',installation='20000000-0000-4000-8000-000000000001';
const op=(n:number)=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return{promise,resolve};}
function fixture(){
  const values=new Map<string,{privacy:NotificationPrivacy;filter:NotificationFilter;revision:number}>([[a,{privacy:1,filter:null,revision:0}],[b,{privacy:4,filter:'all',revision:7}]]),receipts=new Map<string,unknown>();
  const calls:{actor:string;command:NotificationPreferencesCommand}[]=[],observers=new Set<()=>void>(),timers=new Set<()=>void>();let nonce=0,writes=0;
  const run=async(actor:string,c:NotificationPreferencesCommand):ReturnType<NotificationPreferencesRpc>=>{
    const value=values.get(actor)!;if(c.name==='get_notification_preferences_v1')return{data:{installation_id:installation,...value},error:null};
    const p=c.params,key=actor+':'+p.p_operation;if(receipts.has(key))return{data:receipts.get(key),error:null};
    if(p.p_expected_revision!==value.revision)return{data:null,error:{code:'40001'}};
    const revision=value.revision+(value.privacy===p.p_privacy&&value.filter===p.p_filter?0:1),next={privacy:p.p_privacy,filter:p.p_filter,revision};values.set(actor,next);writes++;
    const receipt={installation_id:installation,operation_id:p.p_operation,...next};receipts.set(key,receipt);return{data:receipt,error:null};
  };
  const port={run};
  const leaseFor=(actor:string)=>({userId:actor,sessionKey:'synthetic-'+actor,notificationPreferences:(async(command,signal)=>{calls.push({actor,command});return port.run(actor,command);}) as NotificationPreferencesRpc});
  let lease:ReturnType<typeof leaseFor>|null=leaseFor(a),view:AuthView=Object.freeze({status:'authenticated',userId:a,companyId:null,companyLoading:false,error:null});
  const auth={snapshot:()=>view,currentLease:()=>lease,subscribe:(fn:()=>void)=>{observers.add(fn);return()=>{observers.delete(fn);};}};
  const host=createPersistentNotificationPreferencesHost({auth,installationId:installation,createOperationId:()=>op(++nonce),schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:1000});
  return{host,calls,port,run,values,counts:()=>({nonce,writes}),switchTo:(user:string|null)=>{lease=user?leaseFor(user):null;view=Object.freeze({...view,status:user?'authenticated':'signed-out',userId:user});for(const f of [...observers])f();},
    company:()=>{view=Object.freeze({...view,companyId:installation,companyLoading:true});for(const f of [...observers])f();},timeout:()=>{for(const f of [...timers])f();}};
}
async function idle(f:ReturnType<typeof fixture>){for(let i=0;i<50;i++){if(!f.host.snapshot().busy)return;await new Promise(r=>setImmediate(r));}throw Error('Preferences host not idle');}
function safe(f:ReturnType<typeof fixture>){assert.equal(f.host.snapshot().ready,false);assert.equal(f.host.snapshot().privacy,1);assert.equal(f.host.snapshot().filter,null);}

test('load precedes ready, staging does not mutate persisted state, and same-lease company change does not reload',async()=>{
  const f=fixture();try{safe(f);assert.equal(f.host.setPrivacy(4),false);await idle(f);assert.equal(f.host.snapshot().ready,true);assert.equal(f.calls.length,1);
    assert(f.host.setPrivacy(3));assert(f.host.setFilter('important'));assert.equal(f.host.snapshot().privacy,1);assert.equal(f.host.snapshot().filter,null);assert.equal(f.host.snapshot().dirty,true);
    const before=f.host.snapshot();f.company();assert.equal(f.host.snapshot(),before);assert.equal(f.calls.length,1);assert(f.host.cancel());assert.equal(f.host.snapshot().dirty,false);assert.equal(f.host.snapshot().stagedPrivacy,1);assert.equal(f.counts().writes,0);
  }finally{f.host.dispose();}
});

test('save requires ACK plus load; lost ACK retains immutable nonce and explicit retry loads latest rather than old receipt',async()=>{
  const f=fixture();try{await idle(f);f.host.setPrivacy(2);f.host.setFilter('important');let drop=true;
    f.port.run=async(actor,c)=>{const reply=await f.run(actor,c);if(c.name==='set_notification_preferences_v1'&&drop){drop=false;throw Error('Synthetic lost ACK');}return reply;};
    assert.equal(await f.host.save(),false);safe(f);assert.equal(f.host.snapshot().stage,'uncertain');assert.equal(f.host.setPrivacy(4),false);assert.equal(await f.host.save(),false);
    assert.equal(f.counts().nonce,1);assert.equal(f.counts().writes,1);assert.equal(f.calls.length,2);f.values.set(a,{privacy:4,filter:'all',revision:2});
    assert.equal(await f.host.reload(),false);assert.equal(f.host.snapshot().stage,'uncertain');safe(f);
    assert(await f.host.retry());assert.equal(f.counts().nonce,1);assert.equal(f.counts().writes,1);const setCalls=f.calls.filter(c=>c.command.name==='set_notification_preferences_v1');assert.deepEqual(setCalls[0].command,setCalls[1].command);
    assert.equal(f.host.snapshot().privacy,4);assert.equal(f.host.snapshot().filter,'all');assert.equal(f.host.snapshot().revision,2);assert.equal(f.host.snapshot().ready,true);assert.equal(f.calls.at(-1)!.command.name,'get_notification_preferences_v1');
  }finally{f.host.dispose();}
});

test('CAS conflict permits no save/rebase until an explicit load and fresh user intent',async()=>{
  const f=fixture();try{await idle(f);f.host.setPrivacy(2);f.values.set(a,{privacy:4,filter:'all',revision:1});assert.equal(await f.host.save(),false);safe(f);assert.equal(f.host.snapshot().stage,'reload-required');
    assert.equal(await f.host.retry(),false);assert.equal(f.host.setFilter('important'),false);assert.equal(f.calls.length,2);assert(await f.host.reload());
    assert.equal(f.host.snapshot().privacy,4);assert.equal(f.host.snapshot().revision,1);f.host.setPrivacy(3);assert(await f.host.save());assert.equal(f.counts().nonce,2);assert.equal(f.counts().writes,1);
    const writes=f.calls.map(c=>c.command).filter(c=>c.name==='set_notification_preferences_v1');assert.notEqual(writes[0].params.p_operation,writes[1].params.p_operation);
  }finally{f.host.dispose();}
});

test('failure on initial load or required post-ACK load never fabricates defaults as persisted ready/consent',async()=>{
  const f=fixture();try{let fail=true;f.port.run=async(actor,c)=>fail&&c.name==='get_notification_preferences_v1'?{data:null,error:{code:'P0001'}}:f.run(actor,c);
    await idle(f);safe(f);assert.equal(f.host.snapshot().stage,'reload-required');assert.equal(f.host.snapshot().revision,null);assert.equal(f.host.setFilter('all'),false);assert.equal(f.counts().writes,0);
    fail=false;assert(await f.host.reload());f.host.setPrivacy(3);f.port.run=async(actor,c)=>{if(c.name==='get_notification_preferences_v1')return{data:{installation_id:installation,privacy:1,filter:null,revision:0},error:null};return f.run(actor,c);};
    assert.equal(await f.host.save(),false);safe(f);assert.equal(f.counts().writes,1);assert.equal(await f.host.save(),false);assert.equal(await f.host.retry(),false);
    f.port.run=f.run;assert(await f.host.reload());assert.equal(f.host.snapshot().privacy,3);assert.equal(f.host.snapshot().ready,true);
  }finally{f.host.dispose();}
});

test('late A load/save after account B cannot change B preferences or write under B identity',async()=>{
  for(const mode of ['load','save'] as const){const f=fixture(),held=deferred();try{if(mode==='save'){await idle(f);f.host.setPrivacy(2);}
    f.port.run=async(actor,c)=>{if(actor===a&&(mode==='load'?c.name==='get_notification_preferences_v1':c.name==='set_notification_preferences_v1'))await held.promise;return f.run(actor,c);};
    const pending=mode==='save'?f.host.save():Promise.resolve(false);await new Promise(r=>setImmediate(r));f.switchTo(b);safe(f);await idle(f);assert.equal(f.host.snapshot().privacy,4);assert.equal(f.host.snapshot().revision,7);
    held.resolve();if(mode==='save')assert.equal(await pending,false);await new Promise(r=>setImmediate(r));assert.equal(f.host.snapshot().privacy,4);assert.equal(f.host.snapshot().filter,'all');assert(!f.calls.some(c=>c.actor===b&&c.command.name==='set_notification_preferences_v1'));
  }finally{held.resolve();f.host.dispose();}}
});

test('cancel or timeout of a dispatched save retains uncertain intent; late reply cannot claim ready',async()=>{
  for(const mode of ['cancel','timeout'] as const){const f=fixture(),held=deferred();try{await idle(f);f.host.setPrivacy(2);f.port.run=async(actor,c)=>{if(c.name==='set_notification_preferences_v1')await held.promise;return f.run(actor,c);};
    const pending=f.host.save();await new Promise(r=>setImmediate(r));if(mode==='cancel')assert(f.host.cancel());else f.timeout();assert.equal(await pending,false);safe(f);assert.equal(f.host.snapshot().stage,'uncertain');
    held.resolve();await new Promise(r=>setImmediate(r));safe(f);f.port.run=f.run;assert(await f.host.retry());assert.equal(f.counts().nonce,1);assert.equal(f.counts().writes,1);assert.equal(f.host.snapshot().privacy,2);
  }finally{held.resolve();f.host.dispose();}}
});

test('logout and disposal reset safe view and reject old operations without raw diagnostics',async()=>{
  const f=fixture();try{await idle(f);f.host.setPrivacy(4);f.host.setFilter('all');f.switchTo(null);safe(f);assert.equal(f.host.snapshot().stage,'inactive');assert.equal(await f.host.save(),false);assert.equal(await f.host.retry(),false);
    f.switchTo(a);await idle(f);assert.equal(f.host.snapshot().privacy,1);f.host.dispose();safe(f);assert.equal(await f.host.reload(),false);assert.equal(f.host.setPrivacy(2),false);assert(!JSON.stringify(f.host.snapshot()).includes(a));assert(!JSON.stringify(f.host.snapshot()).includes('operationId'));
  }finally{f.host.dispose();}
});
