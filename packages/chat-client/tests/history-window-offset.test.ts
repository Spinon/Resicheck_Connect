import test from 'node:test';
import assert from 'node:assert/strict';
import {createHistoryWindow} from '../src/history-window.ts';
import {createRecentHistoryRead} from '../src/recent-history-read.ts';
import {createTextSessionChannel} from '../src/text-session-channel.ts';
const user='10000000-0000-4000-8000-000000000001',company='20000000-0000-4000-8000-000000000001',conversation='30000000-0000-4000-8000-000000000001';
async function decode(accepted_at:string){
 const window=createHistoryWindow({context:{userId:user,sessionKey:'synthetic-offset-only',companyId:company,conversationId:conversation},current:()=>true,schedule:()=>()=>{},timeoutMs:1000,readPort:async()=>({items:[{id:'40000000-0000-4000-8000-000000000001',company_id:company,conversation_id:conversation,sender_id:user,sender_role:'patient',sequence:1,accepted_at,kind:'text',body:'Synthetic offset test',important:false}],hasOlder:false})});
 try{const ok=await window.loadLatest(),view=window.snapshot();return {ok,status:view.status,acceptedAt:view.messages[0]?.acceptedAt,count:view.messages.length};}finally{window.close();}
}
test('PostgREST negative offset preserves the real instant',async()=>{
 const result=await decode('2026-11-07T21:00:26-03:00');assert.equal(result.ok,true);assert.equal(result.acceptedAt,Date.parse('2026-11-08T00:00:26Z'));
});
test('numeric offsets preserve day year and leap-day rollover',async()=>{
 for(const [wire,utc]of [
  ['2026-01-01T00:15:00+01:00','2025-12-31T23:15:00Z'],
  ['2026-12-31T23:30:00-02:00','2027-01-01T01:30:00Z'],
  ['2024-02-29T23:59:59-03:30','2024-03-01T03:29:59Z'],
  ['2026-02-28T23:59:00-01:00','2026-03-01T00:59:00Z'],
  ['2026-11-08T05:45:26+05:45','2026-11-08T00:00:26Z'],
  ['2026-11-08T23:59:00+23:59','2026-11-08T00:00:00Z'],
  ['2026-11-08T00:00:00-23:59','2026-11-08T23:59:00Z'],
 ] as const){const result=await decode(wire);assert.equal(result.ok,true,wire);assert.equal(result.acceptedAt,Date.parse(utc),wire);}
});
test('one through six fractional digits retain millisecond truncation with UTC and offsets',async()=>{
 for(const fraction of ['1','12','123','1234','12345','123456'])for(const [local,zone]of [['2026-11-08T00:00:26','Z'],['2026-11-08T00:00:26','+00:00'],['2026-11-08T00:00:26','-00:00'],['2026-11-07T21:00:26','-03:00']] as const){
  const wire=local+'.'+fraction+zone,result=await decode(wire);assert.equal(result.ok,true,wire);assert.equal(result.acceptedAt,Date.parse('2026-11-08T00:00:26Z')+Number(fraction.slice(0,3).padEnd(3,'0')),wire);
 }
});
test('UTC spelling and nonnegative epoch rule remain intact after offset conversion',async()=>{
 for(const wire of ['1970-01-01T00:00:00Z','1970-01-01T00:00:00+00:00','1969-12-31T23:00:00-01:00','1970-01-01T01:00:00+01:00']){const result=await decode(wire);assert.equal(result.ok,true,wire);assert.equal(result.acceptedAt,0,wire);}
 for(const wire of ['1969-12-31T23:59:59.999999Z','1970-01-01T00:30:00+01:00']){const result=await decode(wire);assert.equal(result.ok,false,wire);assert.equal(result.count,0,wire);}
});
test('real local calendar rejects normalized impossible dates in either offset direction',async()=>{
 for(const wire of ['2026-02-29T23:00:00-01:00','2025-02-29T00:00:00+01:00','2100-02-29T12:00:00Z','2026-02-30T12:00:00-03:00','2026-04-31T01:00:00+02:00','2026-00-01T00:00:00Z','2026-13-01T00:00:00Z','2026-01-00T00:00:00Z','2026-01-32T00:00:00Z','2026-11-08T24:00:00+00:00','2026-11-08T23:60:00-03:00','2026-11-08T23:59:60Z']){const result=await decode(wire);assert.equal(result.ok,false,wire);assert.equal(result.status,'failed',wire);assert.equal(result.count,0,wire);}
 for(const wire of ['2000-02-29T12:00:00+03:00','2400-02-29T12:00:00-03:00'])assert.equal((await decode(wire)).ok,true,wire);
});
test('malformed offsets timezone-free timestamps and excessive fractions remain rejected',async()=>{
 for(const wire of ['2026-11-08T00:00:00+24:00','2026-11-08T00:00:00-24:00','2026-11-08T00:00:00+01:60','2026-11-08T00:00:00-00:60','2026-11-08T00:00:00+0300','2026-11-08T00:00:00+3:00','2026-11-08T00:00:00+03:0','2026-11-08T00:00:00+03:00:00','2026-11-08T00:00:00','2026-11-08 00:00:00Z','2026-11-08T00:00:00.Z','2026-11-08T00:00:00.1234567Z','2026-11-08T00:00:00,123Z','2026-11-08T00:00:00Zsuffix']){const result=await decode(wire);assert.equal(result.ok,false,wire);assert.equal(result.count,0,wire);}
});
const offsetWire=()=>({id:'40000000-0000-4000-8000-000000000001',company_id:company,conversation_id:conversation,sender_id:user,sender_role:'patient',sequence:1,accepted_at:'2026-11-07T21:00:26.123456-03:00',kind:'text',body:'Synthetic shared timestamp',important:false});
test('RecentHistory offset validation preserves the original wire spelling for the window',async()=>{
 let probes=0,closed=false;const read=createRecentHistoryRead({companyId:company,conversationId:conversation,current:()=>true,guard:async()=>{probes++;return user;},get:async()=>[offsetWire()],close:()=>{closed=true;}});
 const request={companyId:company,conversationId:conversation,before:null,limit:25 as const},page=await read(request);
 assert.equal(page.items[0].accepted_at,offsetWire().accepted_at);assert.equal(probes,2);assert.equal(closed,false);
 const window=createHistoryWindow({context:{userId:user,sessionKey:'synthetic-recent-offset',companyId:company,conversationId:conversation},current:()=>true,schedule:()=>()=>{},timeoutMs:1000,readPort:read});
 try{assert.equal(await window.loadLatest(),true);assert.equal(window.snapshot().messages[0].acceptedAt,Date.parse('2026-11-08T00:00:26.123Z'));}finally{window.close();}
});
test('LegacyHistory offset validation shares the same instant without real fetch or send',async()=>{
 const paths:string[]=[],fetch:typeof globalThis.fetch=async(input)=>{const url=new URL(String(input));paths.push(url.pathname);if(url.pathname==='/auth/v1/user')return Response.json({id:user,role:'authenticated'});if(url.pathname==='/rest/v1/conversations')return Response.json([{id:conversation,company_id:company,patient_id:user}]);if(url.pathname==='/rest/v1/messages')return Response.json([offsetWire()]);throw Error('Unexpected fake request');};
 const channel=createTextSessionChannel({projectUrl:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',publishableKey:'sb_publishable_synthetic',fetch,now:()=>1000,schedule:()=>()=>{},timeoutMs:1000});
 try{const bound=await channel.bindSession({userId:user,sessionKey:'synthetic-legacy-offset',accessToken:'synthetic-offset-marker',expiresAt:10000});assert(bound.ok);const scope=bound.value.openConversation(company,conversation);assert(scope);const page=await scope.history({companyId:company,conversationId:conversation,after:0,limit:25}) as {ok:boolean;value:{acceptedAt:number}[]};assert.equal(page.ok,true);assert.equal(page.value[0].acceptedAt,Date.parse('2026-11-08T00:00:26.123Z'));assert.deepEqual(paths,['/auth/v1/user','/rest/v1/conversations','/rest/v1/messages','/rest/v1/conversations']);}finally{channel.signOut();}
});
