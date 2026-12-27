import test from 'node:test';import assert from 'node:assert/strict';
import {createBasicTextFetch} from '../src/basic-text-http.ts';
import {createMembershipManagementFetch} from '../src/membership-management-http.ts';
import {createConnectedMembershipManagement} from '../src/connected-membership-management.ts';
import {AUTH_DIAGNOSTIC_ORIGIN as origin} from '../src/auth-diagnostic-http.ts';
const key='sb_publishable_basic_text_fixture',co='a0000000-0000-4000-8000-000000000001',cv='a0000000-0000-4000-8000-000000000002';
const route=origin+'/rest/v1/rpc/send_text';
const payload={p_company:co,p_conversation:cv,p_client_id:'intent-1',p_body:'Texto sintético 👩🏽‍⚕️ e\u0301'};
const init=(body:unknown=payload):RequestInit=>({method:'POST',body:JSON.stringify(body),headers:{apikey:key,Accept:'application/json',Authorization:'Bearer fixture.token','Accept-Profile':'public','Content-Profile':'public','Content-Type':'application/json'},signal:new AbortController().signal,redirect:'error',credentials:'omit'});
const failure={message:'Basic text connection unavailable'};
test('basic text explicitly admits only canonical subject-bound send and retains no-store projection',async()=>{
 const calls:RequestInit[]=[];const response=Response.json({});const send=createBasicTextFetch(async(_,i)=>{calls.push(i!);return response;},key);
 assert.equal(await send(route,init()),response);assert.equal(calls.length,1);assert.equal(calls[0].body,JSON.stringify(payload));
 assert.equal(calls[0].redirect,'error');assert.equal(calls[0].credentials,'omit');assert.equal(calls[0].cache,'no-store');assert.equal(calls[0].referrerPolicy,'no-referrer');assert.equal(new Headers(calls[0].headers).get('Cache-Control'),'no-store');
});
test('default membership boundary still refuses send before I/O and unknown opt-in fails closed',async()=>{
 let calls=0;const native:typeof fetch=async()=>{calls++;return Response.json({});};
 await assert.rejects(createMembershipManagementFetch(native,key)(route,init()));assert.equal(calls,0);
 const deps={publicConfig:{schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',projectUrl:origin,publishableKey:key},fetch:native,createId:()=>co,now:Date.now,schedule:()=>()=>{},timeoutMs:1000};
 const app=createConnectedMembershipManagement(deps);assert.equal(app.textSendEnabled,false);await app.dispose();
 assert.throws(()=>createConnectedMembershipManagement({...deps,textSend:true as never}));assert.equal(calls,0);
});
test('basic send rejects fields, duplicate JSON keys, bounds and malformed text before I/O',async()=>{
 let calls=0;const send=createBasicTextFetch(async()=>{calls++;return Response.json({});},key);
 for(const body of [{...payload,sender_id:co},{...payload,important:true},{...payload,role:'staff'},{...payload,p_company:'invalid'},{...payload,p_client_id:'x'.repeat(81)},{...payload,p_body:' '},{...payload,p_body:'a'.repeat(2001)},{...payload,p_body:'a\u0000b'},null,[]])await assert.rejects(send(route,init(body)),failure);
 for(const body of [' '+JSON.stringify(payload),JSON.stringify(payload).replace('"p_body":','"p_body":"duplicate","p_body":'),JSON.stringify({...payload,p_body:'x'.repeat(33000)})])await assert.rejects(send(route,{...init(),body}),failure);
 assert.equal(calls,0);
});
test('basic send requires exact origin, headers, method and a live cancellation signal',async()=>{
 let calls=0;const send=createBasicTextFetch(async()=>{calls++;return Response.json({});},key);
 for(const url of [route+'?x=1',route+'#x',route.replace('/send_text','/%73end_text'),origin+'.invalid/rest/v1/rpc/send_text',route.replace('https:','http:'),origin+'/rest/v1/messages',origin+'/rest/v1/rpc/set_message_important',origin+'/storage/v1/object/private',origin+'/rest/v1/rpc/arbitrary'])await assert.rejects(send(url,init()),failure);
 for(const patch of [{method:'GET'},{signal:undefined},{redirect:'follow'},{credentials:'include'}])await assert.rejects(send(route,{...init(),...patch} as RequestInit),failure);
 const headerPatches:Record<string,string>[]=[{apikey:'sb_secret_fixture'},{Authorization:'Bearer sb_secret_fixture'},{'Content-Profile':'private'},{'Accept-Profile':'private'},{Cookie:'x=y'},{'X-Actor':co}];
 for(const patch of headerPatches)await assert.rejects(send(route,{...init(),headers:{...(init().headers as Record<string,string>),...patch} as Record<string,string>}),failure);
 const ac=new AbortController();ac.abort();await assert.rejects(send(route,{...init(),signal:ac.signal}),failure);await assert.rejects(send(new Request(route),init()),failure);assert.equal(calls,0);
});
test('existing allowed membership reads pass and transport errors stay generic',async()=>{
 let calls=0;const send=createBasicTextFetch(async()=>{calls++;throw Error('private diagnostic');},key);
 await assert.rejects(send(route,init()),failure);await assert.rejects(send(origin+'/rest/v1/rpc/my_connect_staff_employer',init({})),failure);assert.equal(calls,2);
});
