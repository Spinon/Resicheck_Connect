import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type ServerResponse} from 'node:http';
import {createRegistrationHost} from '../src/registration-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
import type {OnboardingLease} from '../src/onboarding-adapter.ts';

// Real HTTP on one owned loopback server; Auth/lease/data are explicit fixtures.
// No project URL, token, database, external provider or patient data is used.
const a='a2290000-0000-4000-8000-000000000001',b='a2290000-0000-4000-8000-000000000002',request='b2290000-0000-4000-8000-000000000001';
const waitFor=async(check:()=>boolean)=>{for(let i=0;i<300;i++){if(check())return;await new Promise(r=>setTimeout(r,10));}throw Error('Local HTTP condition timed out');};
const promptly=async(promise:Promise<unknown>)=>{let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Caller cancellation waited for host deadline')),500);})]);}finally{clearTimeout(timer);}};
async function fixture(ignoreSignal=false){
 const timers=new Set<ReturnType<typeof setTimeout>>(),observers=new Set<()=>void>();
 const calls:{method:string;name:string;subject:string;cancelled:boolean}[]=[],pending:{response:ServerResponse;body:unknown}[]=[];
 let held=false,label='Primeira pessoa fictícia',subject=a;
 const server=createServer((req,res)=>{
  const method=req.method??'',name=(req.url??'').slice('/rpc/'.length),actor=req.headers['x-synthetic-subject'];
  if(method!=='POST'||!['my_profile_registration','my_profile_registration_request','my_company_registration_page'].includes(name)||typeof actor!=='string'||![a,b].includes(actor)){res.writeHead(400);res.end();return;}
  const row={method,name,subject:actor,cancelled:false};calls.push(row);res.on('close',()=>{if(!res.writableFinished)row.cancelled=true;});
  req.resume();req.on('end',()=>{
   const body=name==='my_profile_registration'?{profile_id:actor,display_name:label,registration_state:'approved',identity_state:'unconfirmed'}:name==='my_profile_registration_request'?{request_id:request,registration_state:'approved'}:{request_ids:[],has_more:false,next_cursor:null};
   if(held)pending.push({response:res,body});else send(res,body);
  });
 });
 function send(res:ServerResponse,body:unknown){if(res.destroyed)return;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(body));}
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});
 const address=server.address();if(!address||typeof address==='string')throw Error('Missing owned address');
 const base='http://127.0.0.1:'+address.port;
 const makeLease=(userId:string):OnboardingLease=>({userId,sessionKey:'synthetic-'+userId,close(){},onboarding:async(command,signal)=>{
  try{const response=await fetch(base+'/rpc/'+command.name,{method:'POST',headers:{'Content-Type':'application/json','x-synthetic-subject':userId},body:JSON.stringify('params'in command?command.params:{}),...(ignoreSignal?{}:{signal}),redirect:'error'});return{data:await response.json(),error:null};}
  catch{return{data:null,error:{code:'UNAVAILABLE'}};}
 }});
 let lease=makeLease(a),state:AuthView={status:'authenticated',userId:a,companyId:null,companyLoading:false,error:null};
 const host=createRegistrationHost({auth:{snapshot:()=>state,currentLease:()=>lease,subscribe:fn=>{observers.add(fn);return()=>{observers.delete(fn);};},signIn:async()=>false,signOut:async()=>undefined},signUp:async()=>{throw Error('No writes permitted');},createRequestId:()=>{throw Error('Read must not create operation');},timeoutMs:5000,schedule:(fn,ms)=>{const t=setTimeout(()=>{timers.delete(t);fn();},ms);timers.add(t);return()=>{clearTimeout(t);timers.delete(t);};}});
 const release=()=>{for(const entry of pending.splice(0))send(entry.response,entry.body);};
 await waitFor(()=>!host.snapshot().busy);
 return{host,calls,pending,hold:()=>{held=true;},fast:(newLabel=label)=>{held=false;label=newLabel;},release,
  switchAccount:()=>{subject=b;lease=makeLease(subject);state={status:'authenticated',userId:subject,companyId:null,companyLoading:false,error:null};for(const fn of [...observers])fn();},
  close:async()=>{host.dispose();held=false;release();await new Promise<void>((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections();});assert.equal(server.listening,false);assert.equal(timers.size,0);assert.equal(observers.size,0);}
 };
}

test('pre-aborted refresh preserves ready state and sends zero additional real HTTP reads',async()=>{
 const f=await fixture();try{
  const before=f.host.snapshot(),count=f.calls.length,ac=new AbortController();ac.abort();
  await assert.rejects(f.host.bind().onRefresh(ac.signal),/Registration unavailable/);
  assert.equal(f.calls.length,count);assert.equal(f.host.snapshot(),before);assert.equal(count,3);
 }finally{await f.close();}
});

test('caller cancellation closes all three real HTTP reads and permits a fresh explicit recovery',async()=>{
 const f=await fixture();try{
  f.hold();const ac=new AbortController(),start=f.calls.length;
  const pending=f.host.bind().onRefresh(ac.signal);const rejected=assert.rejects(pending,/Registration unavailable/);
  await waitFor(()=>f.pending.length===3);ac.abort();await promptly(rejected);
  await waitFor(()=>f.calls.slice(start).filter(r=>r.cancelled).length===3);
  assert.equal(f.host.snapshot().busy,false);assert.equal(f.host.snapshot().profile,null);
  f.fast();await f.host.bind().onRefresh(new AbortController().signal);
  assert.equal(f.host.snapshot().profile?.kind,'profile');assert.equal(f.host.snapshot().busy,false);
  assert(f.calls.every(r=>r.method==='POST'&&r.name.startsWith('my_')));
 }finally{await f.close();}
});

test('uncooperative HTTP port cannot restore cancelled data over a newer successful refresh',async()=>{
 const f=await fixture(true);try{
  f.hold();const ac=new AbortController(),old=f.host.bind().onRefresh(ac.signal),rejected=assert.rejects(old,/Registration unavailable/);
  await waitFor(()=>f.pending.length===3);ac.abort();await promptly(rejected);assert.equal(f.host.snapshot().busy,false);
  f.fast('Nome novo fictício');await f.host.bind().onRefresh(new AbortController().signal);
  const fresh=f.host.snapshot();assert.equal(fresh.profile?.kind==='profile'?fresh.profile.name:null,'Nome novo fictício');
  f.release();await new Promise(r=>setTimeout(r,30));assert.equal(f.host.snapshot(),fresh);
 }finally{await f.close();}
});

test('old HTTP refresh and its later abort cannot cancel or overwrite the next account recovery',async()=>{
 const f=await fixture(true);try{
  f.hold();const ac=new AbortController(),old=f.host.bind().onRefresh(ac.signal),rejected=assert.rejects(old,/Registration unavailable/);
  await waitFor(()=>f.pending.length===3);const oldScope=f.host.snapshot().scopeKey;
  f.fast('Segunda pessoa fictícia');f.switchAccount();await rejected;ac.abort();
  await waitFor(()=>!f.host.snapshot().busy);const fresh=f.host.snapshot();
  assert.notEqual(fresh.scopeKey,oldScope);assert.equal(fresh.profile?.kind==='profile'?fresh.profile.name:null,'Segunda pessoa fictícia');
  assert.equal(f.calls.filter(r=>r.subject===b).length,3);
  f.release();await new Promise(r=>setTimeout(r,30));assert.equal(f.host.snapshot(),fresh);
 }finally{await f.close();}
});
