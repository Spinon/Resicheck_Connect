import test from 'node:test';
import assert from 'node:assert/strict';
import {createStaffInviteRpcAdapter,type StaffInviteCommand,type StaffInviteRpc,type StaffInviteIssueInput} from '../src/staff-invite-rpc.ts';
const id='10000000-0000-4000-8000-000000000001',company='20000000-0000-4000-8000-000000000001',user='30000000-0000-4000-8000-000000000001';
const other='40000000-0000-4000-8000-000000000001',token='0123456789abcdef'.repeat(4),expiry='2026-11-12T12:30:00.000Z';
const issue={requestId:id,companyId:company,token,expiresAt:expiry};
const receipt=()=>({invitation_id:id,company_id:company,expires_at:'2026-11-12T12:30:00+00:00',state:'ready',protocol:'staff-link-v1'});
const acceptance=()=>({invitation_id:id,company_id:company,staff_state:'active',protocol:'staff-link-v1'});
const ok=(data:unknown)=>({data,error:null} as const);
function fixture(){
  let live=true;const calls:{command:StaffInviteCommand;signal:AbortSignal}[]=[];
  const port={run:async(command:StaffInviteCommand):ReturnType<StaffInviteRpc>=>ok(command.name==='accept_staff_link_invite_v1'?acceptance():{...receipt(),state:command.name==='revoke_staff_link_invite_v1'?'revoked':'ready'})};
  const rpc:StaffInviteRpc=async(command,signal)=>{calls.push({command,signal});return port.run(command);};
  const api=createStaffInviteRpcAdapter({userId:user,sessionKey:'synthetic-session',rpc,current:()=>live});
  return{api,calls,port,expire:()=>{live=false;}};
}
const uncertain={ok:false,code:'UNCERTAIN'},unavailable={ok:false,code:'UNAVAILABLE'},invalid={ok:false,code:'INVALID_INPUT'};

test('issue/accept/revoke use only fixed v1 commands and minimal matching receipts',async()=>{
  const f=fixture();
  assert.deepEqual(await f.api.issue(issue),{ok:true,value:{inviteId:id,companyId:company,expiresAt:expiry,state:'ready'}});
  assert.deepEqual(await f.api.accept(id,token),{ok:true,value:{inviteId:id,companyId:company,staffState:'active'}});
  assert.deepEqual(await f.api.revoke({inviteId:id,companyId:company}),{ok:true,value:{inviteId:id,companyId:company,expiresAt:expiry,state:'revoked'}});
  assert.deepEqual(f.calls.map(c=>c.command),[
    {name:'issue_staff_link_invite_v1',params:{p_request:id,p_company:company,p_token:token,p_expires:expiry}},
    {name:'accept_staff_link_invite_v1',params:{p_invite:id,p_token:token}},
    {name:'revoke_staff_link_invite_v1',params:{p_invite:id}},
  ]);
  assert(f.calls.every(c=>Object.isFrozen(c.command)&&Object.isFrozen(c.command.params)));
});

test('configuration and write getters are captured once and unknown fields never dispatched',async()=>{
  const f=fixture(),reads=new Map<string,number>();
  const once=(key:string,value:unknown)=>{reads.set(key,(reads.get(key)??0)+1);if(reads.get(key)!==1)throw Error('Getter reread');return value;};
  const rpc:StaffInviteRpc=async c=>{f.calls.push({command:c,signal:new AbortController().signal});return ok(receipt());};
  const api=createStaffInviteRpcAdapter({get userId(){return once('userId',user) as string;},get sessionKey(){return once('sessionKey','synthetic') as string;},get rpc(){return once('rpc',rpc) as StaffInviteRpc;},get current(){return once('current',()=>true) as ()=>boolean;}});
  const input={get requestId(){return once('requestId',id) as string;},get companyId(){return once('companyId',company) as string;},get token(){return once('token',token) as string;},get expiresAt(){return once('expiresAt',expiry) as string;},get role(){throw Error('Do not read role');}};
  assert.equal((await api.issue(input)).ok,true);assert([...reads.values()].every(count=>count===1));
  assert.deepEqual(Object.keys(f.calls[0].command.params),['p_request','p_company','p_token','p_expires']);
});

test('strict input validation rejects before dispatch without normalizing or echoing secrets',async()=>{
  const f=fixture();
  for(const changed of [{requestId:'bad'},{companyId:'bad'},{token:token.toUpperCase()},{token:token+'0'},
    {expiresAt:'2026-02-30T12:00:00.000Z'},{expiresAt:'2026-11-12T12:30:00Z'},
    {expiresAt:'2026-11-12T12:30:00.000+00:00'},{expiresAt:'2026-11-12T12:30:00.000001Z'}]){
    assert.deepEqual(await f.api.issue({...issue,...changed}),invalid);
  }
  assert.deepEqual(await f.api.issue({get requestId():string{throw Error(token);},companyId:company,token,expiresAt:expiry}),invalid);
  assert.deepEqual(await f.api.accept('bad',token),invalid);assert.deepEqual(await f.api.accept(id,'bad'),invalid);
  assert.deepEqual(await f.api.revoke({inviteId:id,companyId:'bad'}),invalid);assert.equal(f.calls.length,0);
});

test('malformed/mismatched issue responses are uncertain because a write may have committed',async()=>{
  const f=fixture();
  for(const data of [null,[],{...receipt(),invitation_id:other},{...receipt(),company_id:other},{...receipt(),protocol:'other'},
    {...receipt(),expires_at:'2026-11-12T12:30:01Z'},{...receipt(),expires_at:'2026-11-12T12:30:00.000001Z'},
    {...receipt(),state:'active'},{...receipt(),token},{...receipt(),debug:'private'}]){
    f.port.run=async()=>ok(data);assert.deepEqual(await f.api.issue(issue),uncertain);
  }
});

test('all ended issue states remain ended and expiry does not change across explicit retries',async()=>{
  const f=fixture();
  for(const state of ['ready','consumed','revoked','expired'] as const){
    f.port.run=async()=>ok({...receipt(),state});
    assert.deepEqual(await f.api.issue(issue),{ok:true,value:{inviteId:id,companyId:company,expiresAt:expiry,state}});
  }
  assert(f.calls.every(c=>c.command.name==='issue_staff_link_invite_v1'&&c.command.params.p_expires===expiry));
});

test('accept has no company selector and returns only backend-confirmed company; malformed ACK is uncertain',async()=>{
  const f=fixture();f.port.run=async()=>ok({...acceptance(),company_id:other});
  assert.deepEqual(await f.api.accept(id,token),{ok:true,value:{inviteId:id,companyId:other,staffState:'active'}});
  for(const data of [{...acceptance(),invitation_id:other},{...acceptance(),company_id:'bad'},
    {...acceptance(),staff_state:'pending'},{...acceptance(),protocol:'other'},{...acceptance(),token}]){
    f.port.run=async()=>ok(data);assert.deepEqual(await f.api.accept(id,token),uncertain);
  }
});

test('revocation confirms only matching revoked link, not removal of existing membership',async()=>{
  const f=fixture();
  for(const data of [receipt(),{...receipt(),state:'revoked',company_id:other},{...receipt(),state:'revoked',invitation_id:other}]){
    f.port.run=async()=>ok(data);assert.deepEqual(await f.api.revoke({inviteId:id,companyId:company}),uncertain);
  }
});

test('reply accessors are snapshotted and raw backend errors/exceptions are never exposed or retried',async()=>{
  const f=fixture();let reads=0;
  f.port.run=async()=>ok({...receipt(),get company_id(){reads++;return reads===1?company:other;}});
  assert.equal((await f.api.issue(issue)).ok,true);assert.equal(reads,1);
  f.port.run=async()=>{throw Error(token);};assert.deepEqual(await f.api.issue(issue),uncertain);
  f.port.run=async()=>({data:null,error:{code:'P0001',message:token}});assert.deepEqual(await f.api.accept(id,token),uncertain);
  assert.equal(f.calls.length,3);assert(!JSON.stringify(uncertain).includes(token));
});

test('close and session loss discard late receipts; close settles even an uncooperative RPC',async()=>{
  for(const mode of ['close','expire'] as const){
    const f=fixture();let finish!:(value:Awaited<ReturnType<StaffInviteRpc>>)=>void;
    f.port.run=()=>new Promise(resolve=>{finish=resolve;});const pending=f.api.issue(issue);await Promise.resolve();
    if(mode==='close'){f.api.close();assert.deepEqual(await pending,uncertain);assert.equal(f.calls[0].signal.aborted,true);}
    else f.expire();
    finish(ok(receipt()));assert.deepEqual(await pending,uncertain);assert.deepEqual(await f.api.accept(id,token),unavailable);assert.equal(f.calls.length,1);
  }
});

test('abort before dispatch is unavailable; abort after dispatch is uncertain and does not free a live slot',async()=>{
  const f=fixture(),before=new AbortController();before.abort();assert.deepEqual(await f.api.issue(issue,before.signal),unavailable);
  const finishes:((value:Awaited<ReturnType<StaffInviteRpc>>)=>void)[]=[],controllers=Array.from({length:4},()=>new AbortController());
  f.port.run=()=>new Promise(resolve=>{finishes.push(resolve);});
  const pending=controllers.map(c=>f.api.issue(issue,c.signal));await Promise.resolve();controllers.forEach(c=>c.abort());
  for(const result of await Promise.all(pending))assert.deepEqual(result,uncertain);
  assert.deepEqual(await f.api.issue(issue),unavailable);assert.equal(f.calls.length,4);
  finishes.forEach(finish=>finish(ok(receipt())));await new Promise<void>(resolve=>setImmediate(resolve));
  f.port.run=async()=>ok(receipt());assert.equal((await f.api.issue(issue)).ok,true);
});

test('invalid/current throwing/reentrant configuration cannot expose diagnostics or dispatch after close',async()=>{
  assert.throws(()=>createStaffInviteRpcAdapter({get userId():string{throw Error(token);},sessionKey:'s',rpc:async()=>ok(receipt()),current:()=>true}),{message:'Invitation unavailable'});
  const f=fixture();let api:ReturnType<typeof createStaffInviteRpcAdapter>;
  api=createStaffInviteRpcAdapter({userId:user,sessionKey:'s',rpc:async c=>{f.calls.push({command:c,signal:new AbortController().signal});return ok(receipt());},current:()=>{api.close();return true;}});
  assert.deepEqual(await api.issue(issue),unavailable);assert.equal(f.calls.length,0);
  const throwing=createStaffInviteRpcAdapter({userId:user,sessionKey:'s',rpc:async()=>{throw Error('No dispatch');},current:()=>{throw Error(token);}});
  assert.deepEqual(await throwing.issue(issue),unavailable);
});
