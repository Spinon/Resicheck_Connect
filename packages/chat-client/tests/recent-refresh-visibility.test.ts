import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecentConversation} from '../src/recent-conversation.ts';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const row=(sequence:number)=>({id:id(sequence+10),company_id:id(2),conversation_id:id(3),sender_id:id(1),sender_role:'patient',sequence,accepted_at:'2026-11-08T10:00:00Z',kind:'text',body:'Texto fictício',important:false});
const flush=()=>new Promise<void>(r=>setImmediate(r));
function setup(){
 let live=true,writes=0,resolve!:(reply:unknown)=>void,reject!:(e:unknown)=>void;
 let read=async():Promise<unknown>=>({items:[row(1)],hasOlder:false});
 const host=createRecentConversation({context:{userId:id(1),sessionKey:'fake',companyId:id(2),conversationId:id(3)},rpc:async()=>{writes++;throw Error('Unexpected write');},readPort:()=>read(),current:()=>live,createId:()=>id(9),schedule:()=>()=>{},timeoutMs:1000});
 return {host,writes:()=>writes,lose:()=>{live=false;},hold:()=>{read=()=>new Promise((a,b)=>{resolve=a;reject=b;});},resolve:(v:unknown)=>resolve(v),reject:()=>reject(Error('private error'))};
}
test('recent composer preserves draft while validated rows remain visible during refresh',async()=>{
 const f=setup();await f.host.refreshLatest();f.host.setDraft('Rascunho fictício 👩🏽‍⚕️');const rows=f.host.history.snapshot().messages;
 f.hold();const p=f.host.refreshLatest();await flush();assert.equal(f.host.history.snapshot().messages,rows);assert.equal(f.host.snapshot().draft,'Rascunho fictício 👩🏽‍⚕️');assert.equal(f.host.snapshot().canSend,false);
 f.resolve({items:[row(2),row(1)],hasOlder:false});assert(await p);assert.equal(f.host.snapshot().canSend,true);assert.equal(f.host.snapshot().draft,'Rascunho fictício 👩🏽‍⚕️');assert.equal(f.host.history.snapshot().messages.length,2);assert.equal(f.writes(),0);f.host.close();
});
test('read error clears rows without dropping draft or making any write attempt',async()=>{
 const f=setup();await f.host.refreshLatest();f.host.setDraft('Ainda não enviado');f.hold();const p=f.host.refreshLatest();await flush();f.reject();assert.equal(await p,false);assert.equal(f.host.history.snapshot().messages.length,0);assert.equal(f.host.snapshot().draft,'Ainda não enviado');assert(!JSON.stringify(f.host.snapshot()).includes('private error'));assert.equal(f.writes(),0);f.host.close();
});
test('lost context clears composer and retained rows before a late refresh completes',async()=>{
 const f=setup();await f.host.refreshLatest();f.host.setDraft('Não deve reaparecer');f.hold();const p=f.host.refreshLatest();await flush();f.lose();assert.equal(f.host.snapshot().status,'unavailable');assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.history.snapshot().messages.length,0);assert.equal(await p,false);f.resolve({items:[row(2)],hasOlder:false});await flush();assert.equal(f.host.snapshot().draft,'');assert.equal(f.host.history.snapshot().messages.length,0);assert.equal(f.writes(),0);f.host.close();
});
