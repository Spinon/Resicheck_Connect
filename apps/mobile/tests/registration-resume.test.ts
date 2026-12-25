import assert from 'node:assert/strict';
import test from 'node:test';
import {createMembershipHost,type MembershipLease} from '../src/membership-host.ts';
import {staffRequestPolicy} from '../src/staff-request-policy.ts';
import {onboardingPayload,type OnboardingCommand} from '../../../packages/chat-client/src/onboarding-rpc.ts';

const noop=()=>{};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const user='40000000-0000-4000-8000-000000000099';
const company='40000000-0000-4000-8000-000000000098';
function setup(staffEmployer:NonNullable<MembershipLease['staffEmployer']>){
 const lease:MembershipLease={userId:user,sessionKey:'fixture',close:noop,staffEmployer,
  membership:async()=>({data:{items:[{company_id:company,name:'Norte',address:'',phone:'',role:'manager',state:'active',conversation_id:null}],has_more:false,next_cursor:null},error:null})};
 const state={status:'authenticated' as const,userId:user,companyId:null,companyLoading:false,error:null};
 return createMembershipHost({auth:{snapshot:()=>state,currentLease:()=>lease,subscribe:()=>noop,signOut:async()=>{}},
  gate:{matches:l=>l===lease,subscribe:()=>noop},schedule:()=>noop,timeoutMs:3000});
}

test('slow or superseded employer lookup cannot report an error or grant staff access',async()=>{
 let settle!:()=>void,calls=0;
 const first=new Promise<void>(resolve=>{settle=resolve});
 const host=setup(async()=>{
  if(++calls===1){await first;return {data:null,error:{code:'UNAVAILABLE'}}}
  return {data:{state:'none'},error:null};
 });
 const flags:boolean[]=[];
 host.subscribe(()=>flags.push(host.snapshot().staffEmployerFailed));
 try{
  await tick();
  const dir=host.snapshot();
  assert.equal(dir.directoryLoaded,true);
  assert.equal(dir.members[0].role,'manager');
  assert.equal(dir.staffEmployer?.state,'unknown');
  assert.equal(staffRequestPolicy(dir.members,false,user,dir.staffEmployer).allowed,false);
  assert.equal(await host.reload(),true);
  assert.equal(calls,1);
  settle();await tick();
  assert.equal(calls,2);
  assert.equal(host.snapshot().staffEmployer?.state,'none');
  assert.equal(flags.includes(true),false);
 }finally{host.dispose()}
});
test('a real employer failure is visible, remains conservative and clears after a fresh read',async()=>{
 let fail=true;
 const host=setup(async()=>fail?{data:null,error:{code:'UNAVAILABLE'}}:{data:{state:'none'},error:null});
 try{
  await tick();
  assert.equal(host.snapshot().staffEmployerFailed,true);
  assert.equal(host.snapshot().staffEmployer?.state,'unknown');
  fail=false;await host.reload();await tick();
  assert.equal(host.snapshot().staffEmployerFailed,false);
  assert.equal(host.snapshot().staffEmployer?.state,'none');
 }finally{host.dispose()}
});
test('name review can change only the name of the specified pending request',()=>{
 const name='review_pending_company_name_v1' as const;
 const p={p_request:company,p_previous:'Ação',p_name:'ACAO'};
 assert.deepEqual(JSON.parse(onboardingPayload({name,params:p}).body),p);
 assert.equal(JSON.parse(onboardingPayload({name,params:{...p,p_name:null}}).body).p_name,null);
 for(const change of [{p_name:' '},{p_name:'Ação'},{p_request:'none'},{p_name:'A\nB'},{p_name:'A'.repeat(161)},{role:'manager'},{p_cnpj:'other'},{proof:true}])
  assert.throws(()=>onboardingPayload({name,params:{...p,...change}} as OnboardingCommand));
});
