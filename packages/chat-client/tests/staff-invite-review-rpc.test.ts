import test from 'node:test';
import assert from 'node:assert/strict';
import {createStaffInviteReviewRpcAdapter,type StaffInviteReviewRpc,type StaffInviteReviewCommand} from '../src/staff-invite-review-rpc.ts';
const user='10000000-0000-4000-8000-000000000001',invite='20000000-0000-4000-8000-000000000001',company='30000000-0000-4000-8000-000000000001',other='40000000-0000-4000-8000-000000000001';
const token='0123456789abcdef'.repeat(4),expiry='2026-11-12T12:30:00.000Z';
const policy='first-active-bearer-local-proposal' as const;
const preview=()=>({invitation_id:invite,company_id:company,company_name:'Empresa fictícia 🧪',expires_at:'2026-11-12T12:30:00+00:00',recipient_policy:policy,protocol:'staff-link-v2'});
const accepted=()=>({invitation_id:invite,company_id:company,staff_state:'active',protocol:'staff-link-v2'});
const ok=(data:unknown)=>({data,error:null} as const);
const unavailable={ok:false,code:'UNAVAILABLE'},uncertain={ok:false,code:'UNCERTAIN'},invalid={ok:false,code:'INVALID_INPUT'};
function fixture(){
  let live=true;const calls:{command:StaffInviteReviewCommand;signal:AbortSignal}[]=[];
  const port={run:async(command:StaffInviteReviewCommand):ReturnType<StaffInviteReviewRpc>=>ok(command.name==='preview_staff_link_invite_v1'?preview():accepted())};
  const rpc:StaffInviteReviewRpc=async(command,signal)=>{calls.push({command,signal});return port.run(command);};
  const api=createStaffInviteReviewRpcAdapter({userId:user,sessionKey:'synthetic-review-session',rpc,current:()=>live});
  return{api,port,calls,rpc,expire:()=>{live=false;}};
}

test('preview is minimal readonly information, not acceptance; v2 sends explicit expected company',async()=>{
  const f=fixture(),first=await f.api.preview(invite,token);
  assert.deepEqual(first,{ok:true,value:{inviteId:invite,companyId:company,companyName:'Empresa fictícia 🧪',expiresAt:expiry,recipientPolicy:policy}});
  assert(first.ok&&Object.isFrozen(first.value));assert(!JSON.stringify(first).includes(token));
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].command.name,'preview_staff_link_invite_v1');
  assert.deepEqual(await f.api.accept(invite,token,company),{ok:true,value:{inviteId:invite,companyId:company,staffState:'active'}});
  assert.deepEqual(f.calls.map(c=>c.command),[
    {name:'preview_staff_link_invite_v1',params:{p_invite:invite,p_token:token}},
    {name:'accept_staff_link_invite_v2',params:{p_invite:invite,p_token:token,p_expected_company:company}},
  ]);assert(f.calls.every(c=>Object.isFrozen(c.command)&&Object.isFrozen(c.command.params)));
});

test('strict preview decoder rejects wrong ID/protocol/policy, authority fields and malformed public company data',async()=>{
  const f=fixture();
  for(const raw of [null,[],{...preview(),invitation_id:other},{...preview(),company_id:'bad'},{...preview(),protocol:'staff-link-v1'},
    {...preview(),recipient_policy:'anyone'},{...preview(),token},{...preview(),role:'staff'},
    {...preview(),company_name:''},{...preview(),company_name:'x'.repeat(161)},{...preview(),company_name:'bad\nname'},
    {...preview(),company_name:'\ud800'},{...preview(),company_name:'\udc00'},
    {...preview(),expires_at:'2026-02-30T12:00:00Z'},{...preview(),expires_at:'infinity'},{...preview(),expires_at:'2026-11-12T12:30:00.0000001Z'}]){
    f.port.run=async()=>ok(raw);assert.deepEqual(await f.api.preview(invite,token),unavailable);
  }
  assert(f.calls.every(c=>c.command.name==='preview_staff_link_invite_v1'));
});

test('PostgreSQL UTC microseconds normalize downward without extending preview expiry',async()=>{
  const f=fixture();f.port.run=async()=>ok({...preview(),expires_at:'2026-11-12T12:30:00.123999+00:00'});
  const result=await f.api.preview(invite,token);assert(result.ok);assert.equal(result.value.expiresAt,'2026-11-12T12:30:00.123Z');
});

test('accept matching company is enforced in payload; a mismatched or invalid ACK stays uncertain',async()=>{
  const f=fixture();
  for(const raw of [{...accepted(),company_id:other},{...accepted(),invitation_id:other},{...accepted(),protocol:'staff-link-v1'},
    {...accepted(),staff_state:'pending'},{...accepted(),token},null]){
    f.port.run=async()=>ok(raw);assert.deepEqual(await f.api.accept(invite,token,company),uncertain);
    const sent=f.calls.at(-1)!.command;assert(sent.name==='accept_staff_link_invite_v2');assert.equal(sent.params.p_expected_company,company);
  }
});

test('readonly failures are unavailable while dispatched mutation errors are uncertain; never fallback or retry',async()=>{
  const f=fixture();
  for(const error of ['P0001','42501','UNAVAILABLE']){
    f.port.run=async()=>({data:null,error:{code:error,private:token}});
    assert.deepEqual(await f.api.preview(invite,token),unavailable);assert.deepEqual(await f.api.accept(invite,token,company),uncertain);
  }
  f.port.run=async()=>{throw Error(token);};assert.deepEqual(await f.api.preview(invite,token),unavailable);assert.deepEqual(await f.api.accept(invite,token,company),uncertain);
  assert.equal(f.calls.length,8);assert(!f.calls.some(c=>(c.command.name as string)==='accept_staff_link_invite_v1'));
});

test('invalid primitives and closed/expired scope cannot dispatch any RPC',async()=>{
  const f=fixture();
  assert.deepEqual(await f.api.preview('bad',token),invalid);assert.deepEqual(await f.api.preview(invite,token.toUpperCase()),invalid);
  assert.deepEqual(await f.api.accept(invite,token,'bad'),invalid);assert.deepEqual(await f.api.accept(invite,'bad',company),invalid);
  assert.equal(f.calls.length,0);f.expire();assert.deepEqual(await f.api.preview(invite,token),unavailable);assert.deepEqual(await f.api.accept(invite,token,company),unavailable);
  f.api.close();assert.equal(f.calls.length,0);
});

test('configuration and response getters are captured once without reading unknown configuration fields',async()=>{
  const f=fixture(),reads=new Map<string,number>();
  const once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);if(reads.get(key)!==1)throw Error(token);return value;};
  const api=createStaffInviteReviewRpcAdapter({get userId(){return once('userId',user) as string;},get sessionKey(){return once('sessionKey','synthetic') as string;},
    get rpc(){return once('rpc',f.rpc) as StaffInviteReviewRpc;},get current(){return once('current',()=>true) as ()=>boolean;},get logger(){throw Error('Never read');}} as Parameters<typeof createStaffInviteReviewRpcAdapter>[0]);
  const raw=preview();const captured=Object.fromEntries(Object.entries(raw).map(([key,value])=>[key,value]));
  for(const [key,value] of Object.entries(raw))Object.defineProperty(captured,key,{get:()=>once(key,value)});
  f.port.run=async()=>ok(captured);assert.equal((await api.preview(invite,token)).ok,true);assert([...reads.values()].every(n=>n===1));api.close();
});

test('close during pending preview/accept settles safely even when port ignores cancellation',async()=>{
  for(const write of [false,true]){
    const f=fixture();let finish!:(v:Awaited<ReturnType<StaffInviteReviewRpc>>)=>void;
    f.port.run=()=>new Promise(resolve=>{finish=resolve;});
    const pending=write?f.api.accept(invite,token,company):f.api.preview(invite,token);await Promise.resolve();f.api.close();
    assert.deepEqual(await pending,write?uncertain:unavailable);assert.equal(f.calls[0].signal.aborted,true);
    finish(ok(write?accepted():preview()));assert.equal(f.calls.length,1);
  }
});

test('loss of session suppresses late company/acceptance results and never adopts a later session',async()=>{
  for(const write of [false,true]){
    const f=fixture();let finish!:(v:Awaited<ReturnType<StaffInviteReviewRpc>>)=>void;
    f.port.run=()=>new Promise(resolve=>{finish=resolve;});
    const pending=write?f.api.accept(invite,token,company):f.api.preview(invite,token);await Promise.resolve();f.expire();finish(ok(write?accepted():preview()));
    assert.deepEqual(await pending,write?uncertain:unavailable);assert.deepEqual(await f.api.preview(invite,token),unavailable);assert.equal(f.calls.length,1);
  }
});

test('pre-abort never dispatches; canceled preview retains slot until noncooperative I/O settles',async()=>{
  const f=fixture(),pre=new AbortController();pre.abort();assert.deepEqual(await f.api.preview(invite,token,pre.signal),unavailable);
  const controllers=Array.from({length:4},()=>new AbortController()),finishers:((v:Awaited<ReturnType<StaffInviteReviewRpc>>)=>void)[]=[];
  f.port.run=()=>new Promise(resolve=>{finishers.push(resolve);});const pending=controllers.map(c=>f.api.preview(invite,token,c.signal));await Promise.resolve();controllers.forEach(c=>c.abort());
  for(const r of await Promise.all(pending))assert.deepEqual(r,unavailable);
  assert.deepEqual(await f.api.accept(invite,token,company),unavailable);assert.equal(f.calls.length,4);
  finishers.forEach(done=>done(ok(preview())));await new Promise<void>(resolve=>setImmediate(resolve));
  f.port.run=async()=>ok(accepted());assert.equal((await f.api.accept(invite,token,company)).ok,true);
});

test('reentrant close while decoding suppresses a company name and acceptance result',async()=>{
  for(const write of [false,true]){
    const f=fixture();f.port.run=async()=>ok(write?{...accepted(),get company_id(){f.api.close();return company;}}:{...preview(),get company_name(){f.api.close();return 'Do not show';}});
    assert.deepEqual(await (write?f.api.accept(invite,token,company):f.api.preview(invite,token)),write?uncertain:unavailable);
  }
  assert.throws(()=>createStaffInviteReviewRpcAdapter({get userId():string{throw Error(token);},sessionKey:'s',rpc:async()=>ok(null),current:()=>true}),{message:'Invitation unavailable'});
});
