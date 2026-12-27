import test from 'node:test';
import assert from 'node:assert/strict';
import {ACCOUNT_DELETE_DECLARATION,createAccountDeleteIntent,type AccountDeleteContext,type AccountDeleteProof,type AccountDeletePlan,type AccountDeletePreflight,type AccountDeleteReceipt,type AccountDeletePorts,type AccountDeleteSession} from '../src/account-delete-intent.ts';

const id=(n:number)=>'e3000000-0000-4000-8000-'+String(n).padStart(12,'0');
const subject=id(1),other=id(2),password=' synthetic-PASSWORD-do-not-log ';
function deferred<T>(){let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
function fixture(){
 let now=100000,current:AccountDeleteSession|null=Object.freeze({subjectId:subject,sessionKey:'synthetic-lease-A'});
 const listeners=new Set<()=>void>(),timers=new Set<()=>void>();
 const calls:{name:string;context:AccountDeleteContext;signal:AbortSignal;args?:unknown}[]=[];
 const proof=(ctx:AccountDeleteContext):AccountDeleteProof=>({...ctx,purpose:'account-login-deletion',proofId:id(30),issuedAt:now,expiresAt:now+120000});
 const plan=(ctx:AccountDeleteContext):AccountDeletePlan=>({...ctx,status:'ready',planId:id(40),revision:'revision_1',policyVersion:'synthetic_policy_1',expiresAt:now+90000,retainedCategories:['messages','security-audit','backups']});
 let reauth=(ctx:AccountDeleteContext,_password:string,_signal:AbortSignal):Promise<AccountDeleteProof>=>Promise.resolve(proof(ctx));
 let preflight=(ctx:AccountDeleteContext,_proof:AccountDeleteProof,_signal:AbortSignal):Promise<AccountDeletePreflight>=>Promise.resolve(plan(ctx));
 let commit=(ctx:AccountDeleteContext,_proof:AccountDeleteProof,ready:AccountDeletePlan,_signal:AbortSignal):Promise<AccountDeleteReceipt>=>Promise.resolve({subjectId:ctx.subjectId,intentId:ctx.intentId,loginRemoved:true,policyVersion:ready.policyVersion});
 const deps:AccountDeletePorts={session:{current:()=>current,subscribe:f=>{listeners.add(f);return()=>{listeners.delete(f);};}},createId:()=>id(10),now:()=>now,timeoutMs:1000,freshnessMs:60000,
  schedule:f=>{timers.add(f);return()=>{timers.delete(f);};},
  reauthenticate:(ctx,secret,signal)=>{assert.equal(secret,password);calls.push({name:'reauthenticate',context:ctx,signal});return reauth(ctx,secret,signal);},
  preflight:(ctx,p,signal)=>{calls.push({name:'preflight',context:ctx,signal,args:p});return preflight(ctx,p,signal);},
  commit:(ctx,p,ready,signal)=>{calls.push({name:'commit',context:ctx,signal,args:{proof:p,plan:ready}});return commit(ctx,p,ready,signal);},
 };
 const intent=createAccountDeleteIntent(deps);
 return{intent,deps,calls,proof,plan,setTime(n:number){now=n;},current:()=>current,
  change(next:AccountDeleteSession|null){current=next;for(const fn of [...listeners])fn();},
  setReauth(fn:typeof reauth){reauth=fn;},setPreflight(fn:typeof preflight){preflight=fn;},setCommit(fn:typeof commit){commit=fn;},
  expireIO(){for(const fn of [...timers])fn();},count:(name:string)=>calls.filter(c=>c.name===name).length};
}
type Fixture=ReturnType<typeof fixture>;
async function ready(f:Fixture){assert(f.intent.begin());assert(await f.intent.reauthenticate(password,password));assert.equal(f.intent.snapshot().stage,'awaiting-confirmation');}
function declaration(f:Fixture){const p=f.intent.snapshot().plan;assert(p);return{phrase:ACCOUNT_DELETE_DECLARATION,planId:p.planId,revision:p.revision,policyVersion:p.policyVersion,acknowledgeRetainedRecords:true as const};}
async function until(check:()=>boolean){for(let n=0;n<30;n++){if(check())return;await new Promise(resolve=>setImmediate(resolve));}throw Error('Synthetic intent did not settle');}

test('constructor has no I/O/default ports; invalid dependencies fail closed',()=>{
 const f=fixture();try{assert.equal(f.calls.length,0);assert.equal(f.intent.snapshot().stage,'idle');assert.throws(()=>createAccountDeleteIntent({...f.deps,commit:undefined} as never));assert.throws(()=>createAccountDeleteIntent({...f.deps,freshnessMs:300001}));assert.throws(()=>createAccountDeleteIntent({...f.deps,timeoutMs:0}));}finally{f.intent.dispose();}
});
test('two matching password entries alone do not commit; final declaration binds disclosed plan and captured account',async()=>{
 const f=fixture();try{
  await ready(f);assert.equal(f.count('commit'),0);assert.equal(await f.intent.confirm({...declaration(f),phrase:'excluir minha conta'}),false);assert.equal(await f.intent.confirm({...declaration(f),revision:'different'}),false);assert.equal(await f.intent.confirm({...declaration(f),acknowledgeRetainedRecords:false} as never),false);assert.equal(f.count('commit'),0);
  const d=declaration(f);assert(await f.intent.confirm(d));assert.equal(f.intent.snapshot().stage,'login-removed');assert.equal(f.count('commit'),1);assert.equal(f.calls.at(-1)?.context.subjectId,subject);assert.equal(await f.intent.confirm(d),false);assert.equal(f.intent.begin(),false);
 }finally{f.intent.dispose();}
});
test('mismatched/empty password pairs are rejected without invoking any port or trimming password',async()=>{
 const f=fixture();try{assert(f.intent.begin());assert.equal(await f.intent.reauthenticate(password,password.trim()),false);assert.equal(await f.intent.reauthenticate('',''),false);assert.equal(f.calls.length,0);assert.equal(f.intent.snapshot().stage,'captured');assert(await f.intent.reauthenticate(password,password));}finally{f.intent.dispose();}
});
test('fresh reauthentication must return the same subject, lease, intent and deletion purpose',async()=>{
 for(const patch of [{subjectId:other},{sessionKey:'different'},{intentId:id(11)},{purpose:'password-update'},{issuedAt:99999},{expiresAt:100000}]){
  const f=fixture();try{f.setReauth(async ctx=>({...f.proof(ctx),...patch} as AccountDeleteProof));assert(f.intent.begin());assert.equal(await f.intent.reauthenticate(password,password),false);assert.equal(f.count('preflight'),0);assert.equal(f.count('commit'),0);assert.equal(f.intent.snapshot().stage,'failed');}finally{f.intent.dispose();}
 }
});
test('preflight can block without side effects and cannot disclose arbitrary server diagnostics',async()=>{
 const f=fixture();try{f.setPreflight(async()=>({status:'blocked',reasons:['policy-unresolved','management-review']}));assert(f.intent.begin());assert.equal(await f.intent.reauthenticate(password,password),false);assert.deepEqual(f.intent.snapshot().blockers,['policy-unresolved','management-review']);assert.equal(f.intent.snapshot().stage,'blocked');assert.equal(f.count('commit'),0);}finally{f.intent.dispose();}
 const bad=fixture();try{bad.setPreflight(async()=>({status:'blocked',reasons:['Private injected secret']} as never));assert(bad.intent.begin());assert.equal(await bad.intent.reauthenticate(password,password),false);assert.equal(bad.intent.snapshot().stage,'failed');assert(!JSON.stringify(bad.intent.snapshot()).includes('Private injected'));}finally{bad.intent.dispose();}
});
test('preflight account/intent binding and expiry are checked before confirmation',async()=>{
 for(const patch of [{subjectId:other},{sessionKey:'different'},{intentId:id(12)},{expiresAt:99999},{retainedCategories:['unknown-record']}]){
  const f=fixture();try{f.setPreflight(async ctx=>({...f.plan(ctx),...patch} as AccountDeletePlan));assert(f.intent.begin());assert.equal(await f.intent.reauthenticate(password,password),false);assert.equal(f.intent.snapshot().plan,null);assert.equal(f.count('commit'),0);}finally{f.intent.dispose();}
 }
});
test('expired proof, expired plan and clock rollback all prevent final dispatch',async()=>{
 for(const mode of ['proof','plan','rollback']){
  const f=fixture();try{if(mode==='plan')f.setPreflight(async ctx=>({...f.plan(ctx),expiresAt:100010}));await ready(f);const d=declaration(f);f.setTime(mode==='rollback'?99999:mode==='plan'?100011:160001);assert.equal(await f.intent.confirm(d),false);assert.equal(f.count('commit'),0);assert.equal(f.intent.snapshot().stage,'failed');}finally{f.intent.dispose();}
 }
});
test('account switch or replacement lease invalidates an already captured confirmation',async()=>{
 for(const next of [null,Object.freeze({subjectId:other,sessionKey:'synthetic-lease-B'}),Object.freeze({subjectId:subject,sessionKey:'synthetic-lease-A'})]){
  const f=fixture();try{await ready(f);const d=declaration(f);f.change(next);assert.equal(f.intent.snapshot().stage,'cancelled');assert.equal(await f.intent.confirm(d),false);assert.equal(f.count('commit'),0);assert.equal(f.intent.begin(),false);}finally{f.intent.dispose();}
 }
});
test('cancel during reauthentication aborts and ignores a late result even if the port ignores AbortSignal',async()=>{
 const f=fixture(),held=deferred<AccountDeleteProof>();try{
  f.setReauth(()=>held.promise);assert(f.intent.begin());const running=f.intent.reauthenticate(password,password);assert.equal(f.count('reauthenticate'),1);const call=f.calls[0];f.intent.cancel();assert(call.signal.aborted);held.resolve(f.proof(call.context));assert.equal(await running,false);assert.equal(f.intent.snapshot().stage,'cancelled');assert.equal(f.count('preflight'),0);assert.equal(f.count('commit'),0);
 }finally{f.intent.dispose();}
});
test('cancel during preflight suppresses late readiness and never dispatches final action',async()=>{
 const f=fixture(),held=deferred<AccountDeletePreflight>();try{
  f.setPreflight(()=>held.promise);assert(f.intent.begin());const running=f.intent.reauthenticate(password,password);await until(()=>f.count('preflight')===1);const call=f.calls.find(c=>c.name==='preflight')!;f.intent.cancel();held.resolve(f.plan(call.context));assert.equal(await running,false);assert.equal(f.intent.snapshot().stage,'cancelled');assert.equal(f.intent.snapshot().plan,null);assert.equal(f.count('commit'),0);
 }finally{f.intent.dispose();}
});
test('cancel or account switch after final dispatch is uncertain, never claims rollback and never retries',async()=>{
 for(const switchAccount of [false,true]){
  const f=fixture(),held=deferred<AccountDeleteReceipt>();try{
   f.setCommit(()=>held.promise);await ready(f);const d=declaration(f),running=f.intent.confirm(d);await until(()=>f.count('commit')===1);const call=f.calls.at(-1)!;
   if(switchAccount)f.change(Object.freeze({subjectId:other,sessionKey:'synthetic-lease-B'}));else f.intent.cancel();assert(call.signal.aborted);assert.equal(f.intent.snapshot().stage,'uncertain');held.resolve({subjectId:subject,intentId:call.context.intentId,loginRemoved:true,policyVersion:'synthetic_policy_1'});
   assert.equal(await running,false);assert.equal(f.intent.snapshot().stage,'uncertain');assert.equal(await f.intent.confirm(d),false);assert.equal(f.intent.begin(),false);assert.equal(f.count('commit'),1);
  }finally{f.intent.dispose();}
 }
});
test('lost ACK or mismatched final receipt is uncertain without automatic retry',async()=>{
 for(const mismatch of [false,true]){
  const f=fixture();try{f.setCommit(async(ctx,_p,plan)=>{if(!mismatch)throw Error('Private injected backend detail');return{subjectId:other,intentId:ctx.intentId,loginRemoved:true,policyVersion:plan.policyVersion};});await ready(f);const d=declaration(f);assert.equal(await f.intent.confirm(d),false);assert.equal(f.intent.snapshot().stage,'uncertain');assert.equal(await f.intent.confirm(d),false);assert.equal(f.count('commit'),1);assert(!JSON.stringify(f.intent.snapshot()).includes('Private injected'));}finally{f.intent.dispose();}
 }
});
test('bounded ignored preflight times out without progressing or exposing credentials',async()=>{
 const f=fixture(),held=deferred<AccountDeletePreflight>();try{f.setPreflight(()=>held.promise);assert(f.intent.begin());const running=f.intent.reauthenticate(password,password);await until(()=>f.count('preflight')===1);f.expireIO();assert.equal(await running,false);assert.equal(f.intent.snapshot().stage,'failed');assert.equal(f.count('commit'),0);const serialized=JSON.stringify({view:f.intent.snapshot(),calls:f.calls});assert(!serialized.includes(password));assert(!serialized.includes('synthetic-PASSWORD'));}finally{f.intent.dispose();}
});
test('subscriber cancellation before final port dispatch cannot be overridden by a later callback',async()=>{
 const f=fixture();try{await ready(f);const d=declaration(f);const stop=f.intent.subscribe(()=>{if(f.intent.snapshot().stage==='committing')f.intent.cancel();});assert.equal(await f.intent.confirm(d),false);stop();assert.equal(f.intent.snapshot().stage,'cancelled');assert.equal(f.count('commit'),0);}finally{f.intent.dispose();}
});
