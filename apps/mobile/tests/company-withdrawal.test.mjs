import assert from 'node:assert/strict';
import test from 'node:test';
import {createRegistrationHost} from '../src/registration-host.ts';

const id=n=>'c0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const noop=()=>{};
const signal=()=>new AbortController().signal;

for(const outcome of ['withdrawn','failure','rejected']){
 test('APP-290 company registration · '+outcome,async()=>{
  const session={status:'authenticated',userId:id(1),error:null};
  let next=10,current=id(3),closedElsewhere=false;
  const writes=[];
  const company=()=>({request_id:current,company_id:id(4),name:'Anterior',address:'Rua A',phone:'',registration_state:closedElsewhere||outcome==='rejected'?'rejected':'pending',representation_state:'unconfirmed'});
  const lease={sessionKey:'local',userId:id(1),close:noop,onboarding:async({name,params})=>{
   const read={
    my_profile_registration:{profile_id:id(1),display_name:'Teste',registration_state:'approved',identity_state:'unconfirmed',identity_verified:false},
    my_profile_registration_request:{request_id:id(2),registration_state:'approved'},
    my_company_registration_page:{request_ids:current&&!closedElsewhere?[current]:[],has_more:false,next_cursor:null},
    my_company_registration:company()
   }[name];
   if(read)return {data:read,error:null};
   writes.push({name,params});
   if(name==='withdraw_company'){
    if(outcome==='failure')return {data:null,error:{code:'P0001'}};
    const data={...company(),registration_state:'rejected'};
    current=null;
    return {data,error:null};
   }
   if(name!=='request_company')throw Error('Unexpected write');
   current=params.p_request;
   return {data:{...company(),name:params.p_name,address:params.p_address},error:null};
  }};
  const host=createRegistrationHost({auth:{snapshot:()=>session,currentLease:()=>lease,subscribe:()=>noop,signOut:async()=>{}},
   signUp:async()=>{},createRequestId:()=>id(++next),schedule:()=>noop,timeoutMs:5000});
  try{
   await new Promise(resolve=>setImmediate(resolve));
   if(outcome==='rejected'){
    host.bind().onChooseCompanyCorrection(id(3));
    assert.equal(host.snapshot().stage,'company-correction');
    assert.equal(host.bind().selectedCompany.name,'Anterior');
    assert.ok(!host.bind().afterCompanyWithdrawal);
    assert.equal(writes.length,0);
    return;
   }
   host.bind().onChooseCompanyWithdrawal(id(3));
   assert.equal(host.snapshot().stage,'withdraw-company');
   if(outcome==='failure'){
    await assert.rejects(host.bind().onWithdrawCompany(signal()));
    assert.ok(!host.bind().afterCompanyWithdrawal);
    assert.deepEqual(host.snapshot().companyRequestIds,[id(3)]);
    return;
   }
   await host.bind().onWithdrawCompany(signal());
   assert.equal(host.snapshot().stage,'company');
   assert.equal(host.bind().afterCompanyWithdrawal,true);
   assert.equal(host.snapshot().selectedCompanyRequestId,null);
   assert.deepEqual(host.snapshot().companyRequestIds,[]);
   await host.bind().onCompany({name:'Nova Empresa',cnpj:'12ABC34501DE35',address:'Rua B',phone:'0000000000'},signal());
   assert.deepEqual(writes.map(x=>x.name),['withdraw_company','request_company']);
   assert.notEqual(current,id(3));
   assert.deepEqual(host.snapshot().companyRequestIds,[current]);
   assert.equal(writes[1].params.p_trade_name,undefined);
   closedElsewhere=true;
   await host.bind().onRefresh(signal());
   assert.deepEqual(host.snapshot().companyRequestIds,[]);
   assert.deepEqual(host.snapshot().companies,[]);
   assert.ok(!host.bind().afterCompanyWithdrawal);
  }finally{host.dispose();}
 });
}
