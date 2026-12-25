import assert from 'node:assert/strict';
import test from 'node:test';
import {createRegistrationHost} from '../src/registration-host.ts';

const id=n=>'c0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const noop=()=>{};
const signal=()=>new AbortController().signal;

function setup(){
 const session={status:'authenticated',userId:id(1),error:null};
 let state='pending',identity='unconfirmed',writes=0;
 const lease={sessionKey:'local',userId:id(1),close:noop,onboarding:async({name})=>{
  const data={
   my_profile_registration:{profile_id:id(1),display_name:'Teste',registration_state:state,identity_state:identity,identity_verified:false},
   my_profile_registration_request:{request_id:id(2),registration_state:state},
   my_company_registration_page:{request_ids:[id(3)],has_more:false,next_cursor:null},
   my_company_registration:{request_id:id(3),company_id:id(4),name:'Antiga',address:'',phone:'',registration_state:'rejected',representation_state:'unconfirmed'}
  }[name];
  if(!data){writes++;throw Error('Read only');}
  return {data,error:null};
 }};
 const host=createRegistrationHost({auth:{snapshot:()=>session,currentLease:()=>lease,subscribe:()=>noop,signOut:async()=>{}},
  signUp:async()=>{},createRequestId:()=>id(5),schedule:()=>noop,timeoutMs:5000});
 return {host,writes:()=>writes,refresh:async(s,i)=>{state=s;identity=i;await host.bind().onRefresh(signal());}};
}

test('APP-289: only a fresh eligible profile opens a company form, including history',async()=>{
 const {host,writes,refresh}=setup();
 try{
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(host.snapshot().profile.state,'pending');
  for(const [state,identity] of [['pending','unconfirmed'],['rejected','unconfirmed'],['approved','disputed'],['pending','confirmed']]){
   await refresh(state,identity);
   assert.equal(host.snapshot().profile.state,state);
   host.bind().onStage('company');
   assert.equal(host.snapshot().stage,'status');
   host.bind().onChooseCompanyCorrection(id(3));
   assert.equal(host.snapshot().stage,'status');
  }
  await refresh('approved','unconfirmed');
  const old=host.bind();
  old.onStage('company');
  assert.equal(host.snapshot().stage,'company');
  host.bind().onStage('status');
  host.bind().onChooseCompanyCorrection(id(3));
  assert.equal(host.snapshot().stage,'company-correction');
  host.bind().onStage('status');
  await refresh('pending','unconfirmed');
  old.onStage('company');
  assert.equal(host.snapshot().stage,'status');
  assert.equal(writes(),0);
 }finally{host.dispose();}
});
