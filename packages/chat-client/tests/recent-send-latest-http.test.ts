import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type ServerResponse} from 'node:http';
import {createRecentConversation} from '../src/recent-conversation.ts';
import {createTextSessionChannel} from '../src/text-session-channel.ts';

// Owned loopback HTTP; Auth, authorization, rows and ACK are synthetic.
// The injected fetch rewrites only this fixed fictional origin to loopback and
// restores its response URL for the production origin check. No TLS, live Auth,
// remote RLS or Android performance is claimed by this integration.
const origin='https://aaaaaaaaaaaaaaaaaaaa.supabase.co';
const uuid=(n:number)=>'a2370000-0000-4000-8000-'+String(n).padStart(12,'0');
const user=uuid(1),company=uuid(2),conversation=uuid(3);
const row=(sequence:number,body='Mensagem ficticia '+sequence)=>({
 id:uuid(100+sequence),company_id:company,conversation_id:conversation,sender_id:user,
 sender_role:'patient',sequence,accepted_at:'2026-11-10T02:00:00.000Z',kind:'text',body,important:false
});
const waitFor=async(check:()=>boolean)=>{for(let i=0;i<200;i++){if(check())return;await new Promise(r=>setTimeout(r,5));}throw Error('Synthetic HTTP condition timed out');};
type Call={method:string;path:string;query:URLSearchParams};
async function fixture(rows=1){
 const calls:Call[]=[],held:{res:ServerResponse;body:unknown}[]=[],timers=new Set<ReturnType<typeof setTimeout>>();
 const data=Array.from({length:rows},(_,i)=>row(i+1));
 let allow=true,hold:'none'|'all-messages'|'post-ack'='none',writes=0;
 const reply=(res:ServerResponse,body:unknown)=>{if(res.destroyed)return;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(body));};
 const server=createServer((req,res)=>{
  const url=new URL(req.url??'','http://127.0.0.1'),method=req.method??'';
  calls.push({method,path:url.pathname,query:url.searchParams});
  const chunks:Buffer[]=[];req.on('data',chunk=>chunks.push(Buffer.from(chunk)));req.on('end',()=>{
   if(method==='GET'&&url.pathname==='/auth/v1/user'){reply(res,{id:user,role:'authenticated'});return;}
   if(method==='GET'&&url.pathname==='/rest/v1/conversations'){
    assert.equal(url.searchParams.get('company_id'),'eq.'+company);assert.equal(url.searchParams.get('id'),'eq.'+conversation);
    reply(res,allow?[{id:conversation,company_id:company,patient_id:user}]:[]);return;
   }
   if(method==='GET'&&url.pathname==='/rest/v1/messages'){
    assert.equal(url.searchParams.get('company_id'),'eq.'+company);assert.equal(url.searchParams.get('conversation_id'),'eq.'+conversation);
    assert.equal(url.searchParams.get('order'),'sequence.desc');assert.equal(url.searchParams.get('limit'),'26');
    const cursor=url.searchParams.get('sequence'),before=cursor?Number(cursor.slice(3)):Infinity;
    const body=data.filter(r=>r.sequence<before).slice().reverse().slice(0,26);
    if(hold==='all-messages'||hold==='post-ack'&&writes>0)held.push({res,body});else reply(res,body);return;
   }
   if(method==='POST'&&url.pathname==='/rest/v1/rpc/send_text'){
    assert(allow);const params=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    assert.deepEqual(Object.keys(params),['p_company','p_conversation','p_client_id','p_body']);
    assert.equal(params.p_company,company);assert.equal(params.p_conversation,conversation);
    assert.equal(params.p_client_id,'synthetic-intent-1');
    assert.equal(writes,0,'Fixture must never retry a write');
    const accepted=row(data.length+1,params.p_body);data.push(accepted);writes++;reply(res,accepted);return;
   }
   res.writeHead(400);res.end();
  });
 });
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});
 const address=server.address();assert(address&&typeof address!=='string');
 const local='http://127.0.0.1:'+address.port;
 const fetchLocal:typeof globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input));assert.equal(url.origin,origin);
  assert(['/auth/v1/user','/rest/v1/conversations','/rest/v1/messages','/rest/v1/rpc/send_text'].includes(url.pathname));
  const response=await fetch(local+url.pathname+url.search,init);
  Object.defineProperty(response,'url',{value:url.href});return response;
 };
 const schedule=(fn:()=>void,ms:number)=>{const t=setTimeout(()=>{timers.delete(t);fn();},ms);timers.add(t);return()=>{clearTimeout(t);timers.delete(t);};};
 const channel=createTextSessionChannel({projectUrl:origin,publishableKey:'sb_publishable_synthetic',fetch:fetchLocal,now:()=>1000,schedule,timeoutMs:5000});
 const binding=await channel.bindSession({userId:user,sessionKey:'synthetic-loopback',accessToken:'synthetic-offline-token',expiresAt:60000});
 assert(binding.ok);const context=binding.value.openConversation(company,conversation);assert(context?.readRecent);
 const host=createRecentConversation({context:{userId:user,sessionKey:'synthetic-loopback',companyId:company,conversationId:conversation},
  rpc:context.rpc,readPort:context.readRecent,current:context.active,createId:()=> 'synthetic-intent-1',schedule,timeoutMs:5000});
 assert(await host.refreshLatest());assert.equal(calls.length,4); // Auth + guarded initial GET.
 const release=()=>{hold='none';for(const pending of held.splice(0))reply(pending.res,pending.body);};
 return{host,calls,held,context,writes:()=>writes,deny:()=>{allow=false;},hold:(mode:typeof hold)=>{hold=mode;},release,
  close:async()=>{host.close();channel.signOut();release();await new Promise<void>((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();});assert.equal(timers.size,0);}
 };
}
const paths=(calls:Call[])=>calls.map(c=>c.method+' '+c.path);
const writeTriplet=['GET /rest/v1/conversations','POST /rest/v1/rpc/send_text','GET /rest/v1/conversations'];
const readTriplet=['GET /rest/v1/conversations','GET /rest/v1/messages','GET /rest/v1/conversations'];

test('ready latest dispatches guarded POST before any retained messages response',async()=>{
 const f=await fixture();let sending:Promise<boolean>|undefined;
 try{
  const start=f.calls.length;f.hold('all-messages');f.host.setDraft('Envio ficticio sem espera');
  sending=f.host.send();await waitFor(()=>f.held.length===1);
  const writesBeforeRelease=f.writes(),callsBeforeRelease=paths(f.calls.slice(start));
  // Releasing always closes the fixture, including the expected baseline failure.
  f.release();assert(await sending);
  assert.equal(writesBeforeRelease,1,'Latest ready send was blocked behind a redundant pre-send messages GET');
  assert.deepEqual(callsBeforeRelease,[...writeTriplet,...readTriplet.slice(0,2)]);
  assert.equal(f.writes(),1);
 }finally{f.release();if(sending)await sending;await f.close();}
});

test('ready latest uses six guarded HTTP requests per send instead of nine',async()=>{
 const f=await fixture();try{
  const start=f.calls.length;f.host.setDraft('Contagem ficticia');assert(await f.host.send());
  const actual=paths(f.calls.slice(start));
  assert.equal(actual.length,6,'Expected one guarded write plus one guarded authoritative read');
  assert.deepEqual(actual,[...writeTriplet,...readTriplet]);assert.equal(f.writes(),1);
  assert.equal(f.host.history.snapshot().messages.at(-1)?.text,'Contagem ficticia');
 }finally{await f.close();}
});

test('accepted ACK keeps sending and own receipt while authoritative post-read is retained',async()=>{
 const f=await fixture();let sending:Promise<boolean>|undefined;
 try{
  f.hold('post-ack');f.host.setDraft('ACK ficticio confirmado');sending=f.host.send();
  await waitFor(()=>f.held.length===1&&f.host.snapshot().provisional.length===1);
  const state=f.host.snapshot();assert.equal(state.sending,true);assert.equal(state.canSend,false);
  assert.equal(state.draft,'');assert.equal(state.pending.length,0);assert.equal(state.provisional[0].own,true);
  assert.equal(state.provisional[0].text,'ACK ficticio confirmado');assert.equal(f.writes(),1);
  f.release();assert(await sending);assert.equal(f.host.snapshot().sending,false);
  assert.equal(f.host.snapshot().provisional.length,0);
  assert.equal(f.host.history.snapshot().messages.filter(r=>r.text==='ACK ficticio confirmado').length,1);
 }finally{f.release();if(sending)await sending;await f.close();}
});

test('conversation preguard revocation blocks POST even with a previously ready latest window',async()=>{
 const f=await fixture();try{
  f.deny();const start=f.calls.length;f.host.setDraft('Nao deve ser enviado');assert.equal(await f.host.send(),false);
  assert.equal(f.writes(),0);assert.deepEqual(paths(f.calls.slice(start)),['GET /rest/v1/conversations']);
  assert.equal(f.context.active(),false);assert.equal(f.host.snapshot().status,'unavailable');
  assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.history.snapshot().messages.length,0);
 }finally{await f.close();}
});

test('older window still refreshes latest before guarded POST and keeps nine requests',async()=>{
 const f=await fixture(30);try{
  assert(await f.host.loadOlder());assert.equal(f.host.history.snapshot().olderWindow,true);
  const start=f.calls.length;f.host.setDraft('Retorno ficticio ao recente');assert(await f.host.send());
  assert.deepEqual(paths(f.calls.slice(start)),[...readTriplet,...writeTriplet,...readTriplet]);
  assert.equal(f.writes(),1);assert.equal(f.host.history.snapshot().olderWindow,false);
  assert.equal(f.host.history.snapshot().messages.at(-1)?.text,'Retorno ficticio ao recente');
 }finally{await f.close();}
});
