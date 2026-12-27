import test from 'node:test';
import assert from 'node:assert/strict';
import {createOnboardingAdapter,type OnboardingLease} from '../src/onboarding-adapter.ts';
import type {OnboardingCommand,OnboardingReply} from '../../../packages/chat-client/src/onboarding-rpc.ts';
const user='00000000-0000-4000-8000-000000000001',rid=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const signal=()=>new AbortController().signal,ok=(data:unknown):OnboardingReply=>({data,error:null});
const form={name:'Synthetic corrected',cpf:'01234567890'};
function fixture(){
  let request=rid(1),state='rejected';const calls:OnboardingCommand[]=[];
  const profile=()=>({profile_id:user,display_name:'Synthetic person',registration_state:state,identity_state:'unconfirmed'});
  const company=(id:string)=>({request_id:id,company_id:rid(999),name:'Synthetic company',address:'',phone:'',registration_state:'rejected',representation_state:'unconfirmed'});
  const ids=Array.from({length:12},(_,i)=>rid(100+i));
  const port={rpc:async(command:OnboardingCommand):Promise<OnboardingReply>=>{
    switch(command.name){
      case 'my_profile_registration':return ok(profile());
      case 'my_profile_registration_request':return ok({request_id:request,registration_state:state});
      case 'my_company_registration_page':{const available=ids.filter(id=>command.params.p_after===null||id>command.params.p_after),page=available.slice(0,10);return ok({request_ids:page,has_more:available.length>10,next_cursor:available.length>10?page.at(-1):null});}
      case 'my_company_registration':return ok(company(command.params.p_request));
      case 'withdraw_profile':assert.equal(command.params.p_request,request);state='rejected';return ok(profile());
      case 'resubmit_profile':assert.equal(command.params.p_previous,request);request=command.params.p_request;state='pending';return ok(profile());
      default:throw Error('Unexpected endpoint');
    }
  }};
  const lease:OnboardingLease={userId:user,sessionKey:'synthetic-recovery',close:()=>{},onboarding:async command=>{calls.push(command);return port.rpc(command);}};
  return{port,lease,calls,reject:()=>{state='rejected';}};
}
test('twelve requests recover by two bounded pages without legacy overflow failure',async()=>{
  const f=fixture(),api=createOnboardingAdapter(f.lease,()=>{throw Error('Reads must not generate request IDs');});
  const first=await api.load(signal());assert.equal(first.profileRequestId,rid(1));assert.equal(first.companies.length,10);assert.equal(first.nextCompanyCursor,rid(109));
  const second=await api.loadCompanyPage(first.nextCompanyCursor,signal());assert.equal(second.companies.length,2);assert.equal(second.nextCursor,null);
  assert.equal(new Set([...first.companyRequestIds,...second.requestIds]).size,12);assert(!f.calls.some(c=>c.name==='my_company_registration_index'));
});
test('a new adapter recovers profile intention then withdraws and resubmits without CPF journal',async()=>{
  const f=fixture();await createOnboardingAdapter(f.lease,()=>rid(90)).load(signal());
  let next=1000;const restarted=createOnboardingAdapter(f.lease,()=>rid(++next));const recovered=await restarted.load(signal());assert.equal(recovered.profileRequestId,rid(1));
  await restarted.withdrawProfile(signal());await restarted.resubmitProfile(form,signal());
  const after=await restarted.load(signal());assert.equal(after.profileRequestId,rid(1002));assert.equal(after.profile.kind,'profile');
  const command=f.calls.find(c=>c.name==='resubmit_profile');assert.equal(command?.params.p_previous,rid(1));assert(!JSON.stringify(after).includes(form.cpf));
});
test('malformed, duplicate and non-progressing cursors fail before status reads',async()=>{
  for(const page of [{request_ids:[rid(2),rid(2)],has_more:false,next_cursor:null},{request_ids:[rid(3),rid(2)],has_more:false,next_cursor:null},{request_ids:Array.from({length:10},(_,i)=>rid(10+i)),has_more:true,next_cursor:rid(9)},{request_ids:[rid(2)],has_more:true,next_cursor:rid(2)}]){
    const f=fixture();f.port.rpc=async()=>ok(page);const api=createOnboardingAdapter(f.lease,()=>rid(1));await assert.rejects(api.loadCompanyPage(null,signal()),/Registration unavailable/);assert.equal(f.calls.filter(c=>c.name==='my_company_registration').length,0);
  }
});
test('abort during page discovery returns no partial companies or later status calls',async()=>{
  const f=fixture(),controller=new AbortController();f.port.rpc=async()=>{controller.abort();return ok({request_ids:[rid(2)],has_more:false,next_cursor:null});};
  await assert.rejects(createOnboardingAdapter(f.lease,()=>rid(1)).loadCompanyPage(null,controller.signal));assert.equal(f.calls.length,1);
});
test('a confirmed correction rejected again uses the recovered request as the new predecessor',async()=>{
  const f=fixture();let id=1000;const api=createOnboardingAdapter(f.lease,()=>rid(++id));await api.load(signal());
  await api.resubmitProfile(form,signal());f.reject();const rejected=await api.load(signal());assert.equal(rejected.profileRequestId,rid(1001));
  await api.resubmitProfile(form,signal());const corrections=f.calls.filter(c=>c.name==='resubmit_profile');
  assert.deepEqual(corrections.map(c=>[c.params.p_previous,c.params.p_request]),[[rid(1),rid(1001)],[rid(1001),rid(1002)]]);
});
test('uncertain correction retries unchanged intention until server observation confirms application',async()=>{
  const f=fixture(),original=f.port.rpc;let first=true,id=2000;
  f.port.rpc=async c=>{if(c.name==='resubmit_profile'&&first){first=false;throw Error('Synthetic failure before commit');}return original(c);};
  const api=createOnboardingAdapter(f.lease,()=>rid(++id));await api.load(signal());await assert.rejects(api.resubmitProfile(form,signal()));await api.load(signal());await api.resubmitProfile(form,signal());
  const corrections=f.calls.filter(c=>c.name==='resubmit_profile');assert.equal(corrections[0]?.params.p_request,corrections[1]?.params.p_request);assert.equal(id,2001);
});
test('lost correction acknowledgement followed by server observation permits a later fresh correction',async()=>{
  const f=fixture(),original=f.port.rpc;let first=true,id=3000;
  f.port.rpc=async c=>{const reply=await original(c);if(c.name==='resubmit_profile'&&first){first=false;throw Error('Synthetic acknowledgement lost after commit');}return reply;};
  const api=createOnboardingAdapter(f.lease,()=>rid(++id));await api.load(signal());await assert.rejects(api.resubmitProfile(form,signal()));
  const observed=await api.load(signal());assert.equal(observed.profileRequestId,rid(3001));f.reject();await api.load(signal());await api.resubmitProfile(form,signal());
  const corrections=f.calls.filter(c=>c.name==='resubmit_profile');assert.deepEqual(corrections.map(c=>[c.params.p_previous,c.params.p_request]),[[rid(1),rid(3001)],[rid(3001),rid(3002)]]);
});
