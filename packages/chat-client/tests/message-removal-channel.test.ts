import{messagesReceivedCommand}from'../src/message-delivery.ts';import{messagesVisualizedCommand}from'../src/message-receipts.ts';
import test from'node:test';import assert from'node:assert/strict';import{createTextSessionChannel}from'../src/text-session-channel.ts';import{removeMessagesCommand,removalChangesCommand}from'../src/message-removal.ts';
const id=(n:number)=>'26200000-0000-4000-8000-'+String(n).padStart(12,'0'),companyId=id(1),conversationId=id(2),userId=id(3),context={companyId,conversationId};
function setup(enabled=true){const calls:{url:URL;init:RequestInit}[]=[];let allowed=true,held:Promise<Response>|null=null;const transport=createTextSessionChannel({projectUrl:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',publishableKey:'sb_publishable_synthetic',enableMessageRemoval:enabled,now:()=>1000,schedule:()=>()=>{},timeoutMs:200,fetch:async(url,init)=>{
 const u=new URL(String(url));calls.push({url:u,init:init!});if(u.pathname==='/auth/v1/user')return Response.json({id:userId,role:'authenticated'});if(u.pathname==='/rest/v1/conversations')return Response.json(allowed?[{id:conversationId,company_id:companyId,patient_id:userId}]:[]);
 if(held){const p=held;held=null;return p;}
 if(u.pathname.endsWith('read_connect_messages_v2'))return Response.json([{id:id(4),company_id:companyId,conversation_id:conversationId,sender_id:userId,sender_role:'patient',sequence:1,accepted_at:'2026-11-17T00:00:00Z',kind:'text',body:'Mensagem removida',important:false,removed_scope:'all'}]);
 if(u.pathname.endsWith('connect_message_removal_changes_v1'))return Response.json({...context,through:'0',latest:'0',hasMore:false,items:[]});
 const p=JSON.parse(init!.body as string);return Response.json({...context,operationId:p.p_operation,scope:p.p_scope,messageIds:p.p_messages,revision:'1'});
 }});
 return{transport,calls,deny:()=>{allowed=false;},hold:(p:Promise<Response>)=>{held=p;}};
}
async function bind(f:ReturnType<typeof setup>){const bound=await f.transport.bindSession({userId,sessionKey:'synthetic',accessToken:'synthetic-token',expiresAt:5000});assert(bound.ok);return bound.value.openConversation(companyId,conversationId)!;}
test('removal OFF exposes no capability; ON pins RPC and projected keyset read',async()=>{
 const off=setup(false),legacy=await bind(off);assert.equal(legacy.messageRemoval,undefined);off.transport.signOut();
 const f=setup(),c=await bind(f);assert(c.messageRemoval);const command=removeMessagesCommand(context,id(5),'all',[id(4)]);const reply=await c.messageRemoval(command,new AbortController().signal) as {revision:string};assert.equal(reply.revision,'1');
 const post=f.calls.find(v=>v.url.pathname.endsWith('/remove_connect_messages_v1'))!;assert.equal(post.init.method,'POST');assert.equal(new Headers(post.init.headers).get('Content-Profile'),'public');assert.equal(new Headers(post.init.headers).get('Authorization'),'Bearer synthetic-token');assert.equal(post.init.credentials,'omit');
 const p=await c.readRecent!({...context,before:null,limit:25});assert.equal(p.items[0].removed_scope,'all');assert(!f.calls.some(v=>v.url.pathname==='/rest/v1/messages'));const query=f.calls.find(v=>v.url.pathname.endsWith('read_connect_messages_v2'))!.url.searchParams;assert.equal(query.get('p_company'),companyId);assert.equal(query.get('p_limit'),'26');f.transport.signOut();
});
test('foreign context, reordered/malformed commands never reach mutation',async()=>{
 const f=setup(),c=await bind(f);const before=f.calls.length;await assert.rejects(c.messageRemoval!(removeMessagesCommand({...context,companyId:id(9)},id(5),'self',[id(4)]),new AbortController().signal));assert.equal(f.calls.length,before);
 const wrong={...removeMessagesCommand(context,id(5),'self',[id(4)]),name:'unreviewed_mutation'};await assert.rejects(c.messageRemoval!(wrong as never,new AbortController().signal));assert(!f.calls.some(v=>v.init.method==='POST'));f.transport.signOut();
});
test('late mutation cannot publish across context revocation',async()=>{
 const f=setup(),c=await bind(f);let release!:(v:Response)=>void;f.hold(new Promise(r=>release=r));
 const pending=c.messageRemoval!(removalChangesCommand(context,'0'),new AbortController().signal);for(let n=0;n<20&&!f.calls.some(v=>v.init.method==='POST');n++)await new Promise(r=>setImmediate(r));
 f.deny();release(Response.json({...context,through:'0',latest:'0',hasMore:false,items:[]}));await assert.rejects(pending);assert.equal(c.active(),false);f.transport.signOut();
});

test('mutable caller fields are captured once before access probe and cannot retarget mutation',async()=>{
 const f=setup(),c=await bind(f);let companies=0,names=0,params=0;const p={get p_company(){companies++;return companies===1?companyId:id(9);},p_conversation:conversationId,p_operation:id(6),p_scope:'self',p_messages:[id(4)]},command={get name(){names++;return'remove_connect_messages_v1';},get params(){params++;return p;}};
 await c.messageRemoval!(command as never,new AbortController().signal);assert.equal(companies,1);assert.equal(names,1);assert.equal(params,1);assert.equal(JSON.parse(f.calls.find(v=>v.url.pathname.endsWith('/remove_connect_messages_v1'))!.init.body as string).p_company,companyId);f.transport.signOut();
});

test('late removed-message receipt failure revalidates access without inventing ACK; real revocation still closes',async()=>{
 for(const revoked of[false,true])for(const name of['mark_connect_messages_received_v1','mark_connect_messages_visualized_v1']as const){
  let allowed=true;const transport=createTextSessionChannel({projectUrl:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',publishableKey:'sb_publishable_synthetic',enableMessageRemoval:true,enableMessageReceipts:true,now:()=>1000,schedule:()=>()=>{},timeoutMs:200,fetch:async(url)=>{const u=new URL(String(url));if(u.pathname==='/auth/v1/user')return Response.json({id:userId,role:'authenticated'});if(u.pathname==='/rest/v1/conversations')return Response.json(allowed?[{id:conversationId,company_id:companyId,patient_id:userId}]:[]);assert(u.pathname.endsWith('/'+name));if(revoked)allowed=false;return Response.json({code:'P0001',message:'Unavailable'},{status:400});}});
  const b=await transport.bindSession({userId,sessionKey:'late-receipt',accessToken:'synthetic-token',expiresAt:5000});assert(b.ok);const c=b.value.openConversation(companyId,conversationId)!;const command=name==='mark_connect_messages_received_v1'?messagesReceivedCommand(companyId,conversationId,[id(4)]):messagesVisualizedCommand(companyId,conversationId,[id(4)]);const reply=await c.messageReceipts!(command,new AbortController().signal);assert.equal(reply.data,null);assert.equal(reply.error?.code,revoked?'42501':'UNAVAILABLE');assert.equal(c.active(),!revoked);transport.signOut();
 }
});
