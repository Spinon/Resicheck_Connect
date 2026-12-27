import test from 'node:test';
import assert from 'node:assert/strict';
import {createMembershipHost,type MembershipLease} from '../src/membership-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
import type {MembershipRpc} from '../../../packages/chat-client/src/membership-directory.ts';
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',co='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',target='30000000-0000-4000-8000-000000000001';
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return{promise,resolve};}
function fixture(){
  let manager=true,targetActive=true,teamWait:Promise<void>|null=null,writeWait:Promise<void>|null=null;
  const listeners=new Set<()=>void>(),writes:{actor:string;company:string;target:string}[]=[];
  const company=(id:string)=>({company_id:id,name:'Empresa fictícia',address:'',phone:''});
  const leaseFor=(id:string):MembershipLease=>({userId:id,sessionKey:'synthetic-'+id,close:()=>{},membership:(async(command)=>{
    switch(command.name){
      case 'my_connect_memberships':return{data:{items:manager?[co,other].map(id=>({...company(id),role:'manager',state:'active',conversation_id:null})):[],has_more:false,next_cursor:null},error:null};
      case 'managed_connect_staff':if(teamWait)await teamWait;return{data:{items:[{company_id:command.params.p_company,user_id:target,display_name:'Funcionário fictício',state:targetActive?'active':'revoked'}],has_more:false,next_cursor:null},error:null};
      case 'revoke_staff':{const company=command.params.p_company,who=command.params.p_user;assert(typeof company==='string'&&typeof who==='string');writes.push({actor:id,company,target:who});if(writeWait)await writeWait;targetActive=false;return{data:null,error:null};}
      default:throw Error('Unexpected fixture command');
    }
  }) as MembershipRpc});
  let lease=leaseFor(a),authView:AuthView=Object.freeze({status:'authenticated',userId:a,companyId:null,companyLoading:false,error:null});
  const host=createMembershipHost({auth:{snapshot:()=>authView,currentLease:()=>lease,subscribe:f=>{listeners.add(f);return()=>{listeners.delete(f);};},signOut:async()=>{}},
    gate:{matches:()=>true,subscribe:()=>()=>{}},schedule:(fn,ms)=>{const timer=setTimeout(fn,ms);return()=>clearTimeout(timer);},timeoutMs:1000});
  return{host,writes,switchActor:()=>{lease=leaseFor(b);authView=Object.freeze({...authView,userId:b});for(const f of [...listeners])f();},
    revokeTarget:()=>{targetActive=false;},loseManager:()=>{manager=false;},holdTeam:(wait:Promise<void>|null)=>{teamWait=wait;},holdWrite:(wait:Promise<void>|null)=>{writeWait=wait;}};
}
async function idle(f:ReturnType<typeof fixture>){for(let i=0;i<50;i++){if(!f.host.snapshot().busy)return;await new Promise(r=>setImmediate(r));}throw Error('Local host not idle');}
async function team(f:ReturnType<typeof fixture>,company=co){await idle(f);assert(await f.host.loadTeam(company));}

test('confirmation binds the original active target, manager company, API and lease',async()=>{
  const f=fixture();try{await team(f);const intent=f.host.bindRevokeConfirmation(target);assert(intent);assert(Object.isFrozen(intent));assert(await intent.confirm());
    assert.deepEqual(f.writes,[{actor:a,company:co,target}]);assert.equal(await intent.confirm(),false);
  }finally{f.host.dispose();}
});

test('late A confirmation cannot revoke through B session even when B manages the same target',async()=>{
  const f=fixture();try{await team(f);const old=f.host.bindRevokeConfirmation(target)!;f.switchActor();await team(f);
    assert.equal(await old.confirm(),false);assert.equal(f.writes.length,0);assert(await f.host.bindRevokeConfirmation(target)!.confirm());assert.equal(f.writes[0].actor,b);
  }finally{f.host.dispose();}
});

test('company A→B→A invalidates the old intent instead of retargeting a global managedCompany',async()=>{
  const f=fixture();try{await team(f);const old=f.host.bindRevokeConfirmation(target)!;await team(f,other);
    assert.equal(await old.confirm(),false);assert.equal(f.writes.length,0);const second=f.host.bindRevokeConfirmation(target)!;await team(f,co);
    assert.equal(await second.confirm(),false);assert.equal(f.writes.length,0);assert(await f.host.bindRevokeConfirmation(target)!.confirm());assert.equal(f.writes[0].company,co);
  }finally{f.host.dispose();}
});

test('background invalidates an open confirmation permanently even after foreground and same team reload',async()=>{
  const f=fixture();try{await team(f);const old=f.host.bindRevokeConfirmation(target)!;f.host.suspend();assert.equal(f.host.bindRevokeConfirmation(target),null);
    f.host.resume();await team(f);assert.equal(await old.confirm(),false);assert.equal(f.writes.length,0);
  }finally{f.host.dispose();}
});

test('target revocation or manager permission loss prevents an old or newly captured confirmation',async()=>{
  const f=fixture();try{await team(f);const old=f.host.bindRevokeConfirmation(target)!;f.revokeTarget();await team(f);
    assert.equal(await old.confirm(),false);assert.equal(f.host.bindRevokeConfirmation(target),null);f.loseManager();await f.host.reload();assert.equal(f.host.bindRevokeConfirmation(target),null);assert.equal(f.writes.length,0);
  }finally{f.host.dispose();}
});

test('cancel and double click consume the intent exactly once before awaiting a mutation',async()=>{
  const f=fixture(),write=deferred();try{await team(f);const cancelled=f.host.bindRevokeConfirmation(target)!;cancelled.cancel();cancelled.cancel();assert.equal(await cancelled.confirm(),false);assert.equal(f.writes.length,0);
    const intent=f.host.bindRevokeConfirmation(target)!;f.holdWrite(write.promise);const first=intent.confirm();assert.equal(await intent.confirm(),false);await new Promise(r=>setImmediate(r));assert.equal(f.writes.length,1);
    write.resolve();assert(await first);assert.equal(await intent.confirm(),false);assert.equal(f.writes.length,1);
  }finally{write.resolve();f.host.dispose();}
});

test('capture while team is loading or after disposal is refused; saved callbacks cannot regain a context',async()=>{
  const f=fixture(),held=deferred();try{await team(f);const stale=f.host.bindRevokeConfirmation(target)!;assert.equal(f.host.bindRevokeConfirmation('not-a-uuid'),null);
    f.holdTeam(held.promise);const loading=f.host.loadTeam(other);assert.equal(f.host.bindRevokeConfirmation(target),null);assert.equal(await stale.confirm(),false);
    held.resolve();await loading;const current=f.host.bindRevokeConfirmation(target)!;f.host.dispose();assert.equal(await current.confirm(),false);assert.equal(f.host.bindRevokeConfirmation(target),null);assert.equal(f.writes.length,0);
  }finally{held.resolve();f.host.dispose();}
});
