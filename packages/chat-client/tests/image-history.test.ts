import test from'node:test';import assert from'node:assert/strict';
import{decodeMessageContent,decodeMessageProjection}from'../src/message-content.ts';
import{createHistoryWindow}from'../src/history-window.ts';import{createRecentHistoryRead}from'../src/recent-history-read.ts';
import{createBasicTextFetch}from'../../../apps/mobile/src/basic-text-http.ts';
const id=(n:number)=>'00520000-0000-4000-8000-'+String(n).padStart(12,'0'),ctx={userId:id(1),sessionKey:'synthetic-images',companyId:id(2),conversationId:id(3)},wire={id:id(10),company_id:ctx.companyId,conversation_id:ctx.conversationId,sender_id:id(4),sender_role:'staff',sequence:1,accepted_at:'2026-11-17T00:00:00Z',kind:'image',body:null,important:false,removed_scope:null};
const options={context:ctx,allowAudio:true,allowRemoval:true,allowImage:true,current:()=>true,schedule:()=>()=>{},timeoutMs:1000};
test('image admission is opt-in, body has no URI and tombstones cannot preserve image authority',()=>{
 assert.throws(()=>decodeMessageContent('image',null,true));assert.deepEqual(decodeMessageContent('image',null,true,true),{kind:'image',text:'Imagem',body:null});
 assert.throws(()=>decodeMessageContent('image','https://private.invalid/image',true,true));
 assert.throws(()=>decodeMessageProjection('image',null,false,'self',true,true,true));
 assert.deepEqual(decodeMessageProjection('text','Mensagem removida',false,'all',true,true,true),{kind:'text',text:'Mensagem removida',body:'Mensagem removida',removedScope:'all'});
});
test('image history persists null body and known removals fence stale rows and cache',async()=>{
 const saved:unknown[]=[];const h=createHistoryWindow({...options,readPort:async()=>({items:[wire],hasOlder:false}),progressiveHistory:{incremental:true,maxBytes:1048576,onSnapshot:v=>saved.push(v)}});
 assert(await h.loadLatest());assert.equal(h.snapshot().messages[0].kind,'image');assert.equal((saved.at(-1)as any).items[0].body,null);
 assert(h.applyRemovals([{messageId:wire.id,scope:'all'}]));assert.equal(h.snapshot().messages[0].text,'Mensagem removida');
 await h.pollLatest();assert.equal(h.snapshot().messages[0].removedScope,'all');assert.equal((saved.at(-1)as any).items[0].kind,'text');assert.equal((saved.at(-1)as any).items[0].body,'Mensagem removida');h.close();
});
test('old/default history rejects an unknown image row rather than decoding it as text',async()=>{
 const h=createHistoryWindow({...options,allowImage:false,readPort:async()=>({items:[wire],hasOlder:false})});assert.equal(await h.loadLatest(),false);assert.equal(h.snapshot().messages.length,0);h.close();
});
test('v3 image projection checks conversation before and after read and requires removal support',async()=>{
 let guards=0;const paths:string[]=[];const common={companyId:ctx.companyId,conversationId:ctx.conversationId,current:()=>true,guard:async()=>{guards++;return ctx.userId;},get:async(path:string)=>{paths.push(path);return[wire];},close(){}};
 assert.throws(()=>createRecentHistoryRead({...common,allowImage:true}));
 const read=createRecentHistoryRead({...common,allowImage:true,allowRemoval:true});const page=await read({companyId:ctx.companyId,conversationId:ctx.conversationId,before:null,limit:25});
 assert.equal(page.items[0].kind,'image');assert.equal(guards,2);assert(paths[0].startsWith('/rest/v1/rpc/read_connect_messages_v3?'));
});
test('native HTTP admission permits v3 only with explicit image+removal flags; does not widen RPC writes',async()=>{
 const origin='https://ibdlvlwdzmsrbqadrudb.supabase.co',key='sb_publishable_fixture',url=origin+'/rest/v1/rpc/read_connect_messages_v3?'+new URLSearchParams({p_company:ctx.companyId,p_conversation:ctx.conversationId,p_limit:'26'});let calls=0;
 const raw:typeof fetch=async()=>{calls++;return Response.json([wire]);},init:RequestInit={method:'GET',headers:{apikey:key,authorization:'Bearer synthetic.only',accept:'application/json','accept-profile':'public'},signal:new AbortController().signal,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'};
 await assert.rejects(createBasicTextFetch(raw,key,{messageRemoval:true})(url,init));assert.equal(calls,0);
 assert.throws(()=>createBasicTextFetch(raw,key,{imageHistory:true}));
 await createBasicTextFetch(raw,key,{messageRemoval:true,imageHistory:true})(url,init);assert.equal(calls,1);
 await assert.rejects(createBasicTextFetch(raw,key,{messageRemoval:true,imageHistory:true})(origin+'/rest/v1/rpc/image_record_inspection',init));assert.equal(calls,1);
});
