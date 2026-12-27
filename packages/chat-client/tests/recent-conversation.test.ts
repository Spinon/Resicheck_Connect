import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecentConversation} from '../src/recent-conversation.ts';
import type {HistoryWindowRequest} from '../src/history-window.ts';
import type {SubjectBoundRpc} from '../src/supabase-send.ts';
const user='10000000-0000-4000-8000-000000000001',company='20000000-0000-4000-8000-000000000001',conversation='30000000-0000-4000-8000-000000000001';
const id=(n:number)=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(sequence:number,body='Mensagem fictícia '+sequence)=>({id:id(sequence),company_id:company,conversation_id:conversation,sender_id:user,sender_role:'patient',sequence,accepted_at:'2026-11-12T12:00:00.000Z',kind:'text',body,important:false});
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return{promise,resolve};}
async function until(test:()=>boolean){for(let i=0;i<100;i++){if(test())return;await flush();}throw Error('Local recent conversation not settled');}
function setup(options:{rows?:number;maxEntries?:number}={}){
  let live=true,nonce=0,writes=0,drop=false;const data=Array.from({length:options.rows??30},(_,i)=>row(i+1)),receipts=new Map<string,ReturnType<typeof row>>();
  const requests:HistoryWindowRequest[]=[],rpcCalls:{name:string;params:Parameters<SubjectBoundRpc>[1]}[]=[],timers=new Set<()=>void>();
  const read=async(request:HistoryWindowRequest)=>{const available=data.filter(r=>request.before===null||r.sequence<request.before).sort((a,b)=>b.sequence-a.sequence);return{items:available.slice(0,25),hasOlder:available.length>25};};
  const rpc:SubjectBoundRpc=async(name,params)=>{assert.equal(name,'send_text');assert.deepEqual(Object.keys(params),['p_company','p_conversation','p_client_id','p_body']);assert.equal(params.p_company,company);assert.equal(params.p_conversation,conversation);
    let receipt=receipts.get(params.p_client_id);if(receipt)assert.equal(receipt.body,params.p_body);else{receipt=row(data.length+1,params.p_body);data.push(receipt);receipts.set(params.p_client_id,receipt);writes++;}
    if(drop){drop=false;throw Error('Synthetic lost ACK');}return{data:receipt,error:null};};
  const ports={read,rpc};const host=createRecentConversation({context:{userId:user,sessionKey:'synthetic-recent',companyId:company,conversationId:conversation},
    rpc:(name,params,signal)=>{rpcCalls.push({name,params});return ports.rpc(name,params,signal);},readPort:async(request)=>{requests.push(request);return ports.read(request);},current:()=>live,createId:()=> 'local-'+(++nonce),schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},timeoutMs:1000,maxEntries:options.maxEntries});
  return{host,ports,read,rpc,data,requests,rpcCalls,lose:()=>{live=false;},dropAck:()=>{drop=true;},counts:()=>({writes,nonce}),timeout:()=>{for(const fn of [...timers])fn();}};
}

test('send from older window returns to latest and deduplicates accepted own text after authorized read',async()=>{
  const f=setup();await f.host.refreshLatest();await f.host.loadOlder();assert.equal(f.host.history.snapshot().olderWindow,true);
  f.host.setDraft('Texto fictício 👩🏾‍⚕️ e e\u0301');assert(await f.host.send());const s=f.host.snapshot(),h=f.host.history.snapshot();
  assert.equal(s.draft,'');assert.equal(s.pending.length,0);assert.equal(s.provisional.length,0);assert.equal(h.olderWindow,false);assert.equal(h.messages.length,25);assert.equal(h.messages.at(-1)!.text,'Texto fictício 👩🏾‍⚕️ e e\u0301');assert.equal(new Set(h.messages.map(m=>m.id)).size,25);assert.equal(f.counts().writes,1);assert(!JSON.stringify(f.rpcCalls[0].params).includes(user));f.host.close();
});

test('lost ACK retains original text/clientID, never auto-retries and preserves a newly edited draft after explicit retry',async()=>{
  const f=setup();await f.host.refreshLatest();f.host.setDraft('Original fictício');f.dropAck();assert.equal(await f.host.send(),false);
  const pending=f.host.snapshot().pending[0];assert.equal(pending.failure?.acceptanceUncertain,true);assert.equal(f.host.snapshot().draft,'Original fictício');assert.equal(f.counts().writes,1);assert.equal(f.rpcCalls.length,1);
  f.host.setDraft('Novo rascunho não enviado');assert.equal(await f.host.send(),false);
  const gate=deferred();f.ports.read=async request=>{await gate.promise;return f.read(request);};const loading=f.host.refreshLatest();await flush();assert.equal(await f.host.retry(pending.clientMessageId),false);assert.equal(f.rpcCalls.length,1);gate.resolve();await loading;f.ports.read=f.read;
  assert(await f.host.retry(pending.clientMessageId));assert.equal(f.counts().writes,1);assert.equal(f.counts().nonce,1);assert.deepEqual(f.rpcCalls[0],f.rpcCalls[1]);assert.equal(f.host.snapshot().draft,'Novo rascunho não enviado');assert.equal(f.host.snapshot().pending.length,0);assert.equal(f.host.history.snapshot().messages.filter(m=>m.text==='Original fictício').length,1);f.host.close();
});

test('draft clears only on accepted receipt; provisional own message disappears on GET and never reemerges after trimming history',async()=>{
  const f=setup({rows:237}),ack=deferred(),history=deferred();let holdAck=true,holdHistory=true;
  f.ports.rpc=async(...args)=>{const reply=await f.rpc(...args);if(holdAck){holdAck=false;await ack.promise;}return reply;};
  f.ports.read=async request=>{if(f.counts().writes>0&&holdHistory){holdHistory=false;await history.promise;}return f.read(request);};
  await f.host.refreshLatest();f.host.setDraft('Aceite fictício aguardando GET');const sending=f.host.send();await until(()=>f.counts().writes===1);assert.equal(f.host.snapshot().draft,'Aceite fictício aguardando GET');
  assert.equal(await f.host.loadOlder(),false);
  ack.resolve();await until(()=>f.host.snapshot().provisional.length===1);assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.snapshot().provisional[0].own,true);history.resolve();assert(await sending);assert.equal(f.host.snapshot().provisional.length,0);
  for(let i=0;i<4;i++)assert(await f.host.loadOlder());assert.equal(f.host.history.snapshot().messages.length,100);assert(!f.host.history.snapshot().messages.some(m=>m.id===id(238)));assert.equal(f.host.snapshot().provisional.length,0);f.host.close();
});

test('close/current loss clear draft, queue and history; held old ACK cannot publish or trigger another read',async()=>{
  for(const mode of ['close','current'] as const){const f=setup(),gate=deferred();f.ports.rpc=async(...args)=>{const reply=await f.rpc(...args);await gate.promise;return reply;};
    await f.host.refreshLatest();f.host.setDraft('Não reapresentar');const sending=f.host.send();await until(()=>f.counts().writes===1);const before=f.requests.length;
    if(mode==='close')f.host.close();else{f.lose();f.host.snapshot();}assert.equal(await sending,false);assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.snapshot().pending.length,0);assert.equal(f.host.history.snapshot().messages.length,0);
    gate.resolve();await flush();assert.equal(f.requests.length,before);assert.equal(f.host.setDraft('Bloqueado'),false);assert.equal(await f.host.send(),false);f.host.close();
  }
});

test('known authorization refusal ends the context without replaying a write',async()=>{
  const f=setup();f.ports.rpc=async()=>({data:null,error:{code:'42501',message:'Private diagnostic'}});await f.host.refreshLatest();f.host.setDraft('Negado');assert.equal(await f.host.send(),false);
  assert.equal(f.host.snapshot().status,'unavailable');assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.snapshot().pending.length,0);assert.equal(f.host.history.snapshot().messages.length,0);assert.equal(f.rpcCalls.length,1);assert.equal(f.counts().writes,0);assert.equal(await f.host.send(),false);assert.equal(f.rpcCalls.length,1);f.host.close();
});

test('older-window read-port revocation/current false prevents dispatching a queued send and hides all private state',async()=>{
  const f=setup();await f.host.refreshLatest();assert(await f.host.loadOlder());assert.equal(f.host.history.snapshot().olderWindow,true);f.host.setDraft('Não escrever');f.ports.read=async()=>{f.lose();throw Error('Private authorization failure');};assert.equal(await f.host.send(),false);
  assert.equal(f.rpcCalls.length,0);assert.equal(f.host.snapshot().status,'unavailable');assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.history.snapshot().messages.length,0);f.host.close();
});

test('code-point2000 conservative send limit preserves Unicode text without normalizing or creating an invalid intent',async()=>{
  const f=setup();await f.host.refreshLatest();const tooMany='👩🏾‍⚕️'.repeat(500);f.host.setDraft(tooMany);assert.equal(await f.host.send(),false);assert.equal(f.host.snapshot().draft,tooMany);assert.equal(f.counts().nonce,0);assert.equal(f.rpcCalls.length,0);
  const valid='e\u0301'.repeat(1000);f.host.setDraft(valid);assert(await f.host.send());assert.equal(f.rpcCalls[0].params.p_body,valid);assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.setDraft('x'.repeat(65537)),false);f.host.close();
});

test('accepted entries and provisional tracking remain bounded without blocking later confirmed sends',async()=>{
  const f=setup({maxEntries:2});await f.host.refreshLatest();for(let i=0;i<10;i++){f.host.setDraft('Confirmada '+i);assert(await f.host.send());assert.equal(f.host.snapshot().provisional.length,0);assert.equal(f.host.snapshot().pending.length,0);assert(f.host.history.snapshot().messages.length<=100);}
  assert.equal(f.counts().writes,10);assert.equal(f.counts().nonce,10);f.host.close();
});

test('receipts outside a recovered latest window are trimmed locally rather than reappearing as recent messages',async()=>{
  const f=setup({maxEntries:30});await f.host.refreshLatest();f.ports.read=async()=>{throw Error('Synthetic GET unavailable');};
  for(let i=0;i<30;i++){f.host.setDraft('Aceita sem GET '+i);assert(await f.host.send());}assert.equal(f.host.snapshot().provisional.length,30);
  f.host.setDraft('Aguardar atualização');assert.equal(await f.host.send(),false);assert.equal(f.counts().writes,30);
  f.ports.read=f.read;assert(await f.host.refreshLatest());assert.equal(f.host.snapshot().provisional.length,0);assert.equal(f.host.history.snapshot().messages.length,25);assert(await f.host.send());assert.equal(f.counts().writes,31);f.host.close();
});


test('ready latest dispatches without a second read and retains the post-ACK refresh barrier',async()=>{
  const f=setup(),gate=deferred();let sending:Promise<boolean>|undefined;
  try{
    await f.host.refreshLatest();const before=f.requests.length;
    f.ports.read=async request=>{await gate.promise;return f.read(request);};
    f.host.setDraft('Synthetic latest without redundant read');sending=f.host.send();
    for(let i=0;i<8;i++)await flush();
    assert.equal(f.rpcCalls.length,1,'the ready recent window must not delay POST behind another read');
    assert.equal(f.requests.length,before+1,'only the post-ACK read should start');
    assert.equal(f.host.snapshot().sending,true);assert.equal(f.host.snapshot().provisional.length,1);
    assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.snapshot().canSend,false);
    assert.equal(await f.host.send(),false);assert.equal(f.rpcCalls.length,1);
    gate.resolve();assert(await sending);assert.equal(f.host.snapshot().provisional.length,0);
    assert.equal(f.host.history.snapshot().messages.at(-1)?.text,'Synthetic latest without redundant read');
  }finally{gate.resolve();await sending;f.host.close();}
});

test('idle and failed history still attempt latest before dispatch and refresh again after ACK',async()=>{
  for(const mode of ['idle','failed'] as const){const f=setup();try{
    if(mode==='failed'){f.ports.read=async()=>{throw Error('Synthetic read outage');};assert.equal(await f.host.refreshLatest(),false);f.ports.read=f.read;}
    assert.equal(f.host.history.snapshot().status,mode);const order:string[]=[];
    f.ports.read=async request=>{order.push('read');return f.read(request);};
    f.ports.rpc=async(...args)=>{order.push('write');return f.rpc(...args);};
    f.host.setDraft('Synthetic '+mode);assert(await f.host.send());
    assert.deepEqual(order,['read','write','read']);assert.equal(f.counts().writes,1);
  }finally{f.host.close();}}
});

test('a failed recovery read does not authorize writes: the independent RPC denial still clears the host',async()=>{
  const f=setup();try{
    f.ports.read=async()=>{throw Error('Synthetic read unavailable');};await f.host.refreshLatest();
    f.ports.rpc=async()=>({data:null,error:{code:'42501'}});f.host.setDraft('Synthetic denied write');
    assert.equal(await f.host.send(),false);assert.equal(f.rpcCalls.length,1);assert.equal(f.counts().writes,0);
    assert.equal(f.host.snapshot().status,'unavailable');assert.equal(f.host.snapshot().draft,'');
    assert.equal(f.host.history.snapshot().messages.length,0);
  }finally{f.host.close();}
});

test('an explicit uncertain retry in a ready window keeps its original intent without a pre-read',async()=>{
  const f=setup();try{
    await f.host.refreshLatest();f.host.setDraft('Synthetic uncertain original');f.dropAck();assert.equal(await f.host.send(),false);
    const entry=f.host.snapshot().pending[0],before=f.requests.length;assert.equal(entry.failure?.retryable,true);
    f.host.setDraft('Synthetic distinct unsent draft');assert(await f.host.retry(entry.clientMessageId));
    assert.equal(f.requests.length,before+1,'the retry retains only its post-ACK history refresh');
    assert.deepEqual(f.rpcCalls[0],f.rpcCalls[1]);assert.equal(f.counts().writes,1);assert.equal(f.counts().nonce,1);
    assert.equal(f.host.snapshot().draft,'Synthetic distinct unsent draft');
  }finally{f.host.close();}
});

test('synchronous context loss during send publication blocks the dispatch even with a ready window',async()=>{
  const f=setup();let stop=()=>{};try{
    await f.host.refreshLatest();f.host.setDraft('Synthetic retired draft');
    stop=f.host.subscribe(()=>{if(f.host.snapshot().pending.length)f.lose();});
    assert.equal(await f.host.send(),false);assert.equal(f.rpcCalls.length,0);assert.equal(f.counts().writes,0);
    assert.equal(f.host.snapshot().status,'unavailable');assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.history.snapshot().messages.length,0);
  }finally{stop();f.host.close();}
});
