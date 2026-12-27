
const test=(await import('node:test')).default,assert=(await import('node:assert/strict')).default;
const {createCompanyRegistryBinding}=await import('../src/company-registry-binding.ts'),{projectCompanyStatus}=await import('../src/registration-forms.ts');
const id=n=>'e2230000-0000-4000-8000-'+String(n).padStart(12,'0'),u=id(1),req=id(2),other=id(3),company=id(4);
const tick=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function make(reply){
 let current=true;const calls=[],events=new Set(),lease={userId:u,sessionKey:'fixture-only',companyRegistry:async(c,s)=>{calls.push({name:c.name,request:c.params.p_request,signal:s});return reply(c,s);}},profile={kind:'profile',name:'Synthetic',state:'approved',identity:'unconfirmed',chatAllowed:false};
 const registrationView={stage:'status',scopeKey:'scope-A',profile,busy:false,companyRequestIds:[req,other],companies:[{name:'Synthetic',state:'approved',representation:'unconfirmed'},{name:'Other',state:'pending',representation:'unconfirmed'}]};const registration={snapshot:()=>registrationView,subscribe:f=>(events.add(f),()=>events.delete(f)),bind:()=>({onRefresh:async()=>{}})};
 const authYes={status:'authenticated'},authNo={status:'signed-out'};const app={auth:{snapshot:()=>current?authYes:authNo,currentLease:()=>current?lease:null,subscribe:f=>(events.add(f),()=>events.delete(f))},registration,members:{snapshot:()=>({busy:false,stage:'ready',members:[{companyId:company,role:'manager',state:'active'}]}),subscribe:()=>()=>{},reload:async()=>true},gate:{matches:l=>current&&l===lease}};
 const b=createCompanyRegistryBinding({app,enabled:true,createId:()=>id(8),now:Date.now,schedule:(f,ms)=>{const t=setTimeout(f,ms);return()=>clearTimeout(t);},timeoutMs:1000});
 return{b,calls,retire(){current=false;for(const f of events)f();}};
}
test('selection automatically reads an existing approved request and never queues provider/finalization',async()=>{
 const f=make(async c=>({data:{request_id:c.params.p_request,state:'approved',company_id:company},error:null}));
 assert(f.b.select(req));await tick();const v=f.b.snapshot().controller.snapshot();assert.equal(v.state,'approved');assert.equal(v.accessReloadRequired,false);
 const n=f.calls.length;assert(n>=1);assert(f.calls.every(c=>c.name==='my_company_registry_check'));assert(f.b.select(req));await tick();assert.equal(f.calls.length,n);f.b.close();
});
test('switching request or losing session retires the automatic read and cannot republish stale data',async()=>{
 let resolve;const delayed=new Promise(r=>resolve=r),f=make(c=>c.params.p_request===req?delayed:Promise.resolve({data:{request_id:other,state:'pending'},error:null}));
 f.b.select(req);await tick();assert(f.b.select(other));await tick();resolve({data:{request_id:req,state:'approved',company_id:company},error:null});await tick();
 assert.equal(f.b.snapshot().controller.snapshot().requestId,other);assert.equal(f.b.snapshot().controller.snapshot().state,'pending');assert.equal(f.calls[0].signal.aborted,true);
 f.retire();assert.equal(f.b.snapshot().controller,null);f.b.close();
});
test('optional own CNPJ accepts legacy DTOs, validates canonical value and refuses mismatched request',()=>{
 const raw={company_id:company,request_id:req,name:'Synthetic',address:'',phone:'',registration_state:'approved',representation_state:'unconfirmed'};
 assert.equal(projectCompanyStatus(raw,req).cnpj,undefined);
 assert.equal(projectCompanyStatus({...raw,cnpj:'12ABC34501DE35'},req).cnpj,'12ABC34501DE35');
 for(const cnpj of ['12.ABC.345/01DE-35','bad',null,'12abc34501de35','12ABC34501DE34'])assert.equal(projectCompanyStatus({...raw,cnpj},req),null);
 assert.equal(projectCompanyStatus({...raw,cnpj:'12ABC34501DE35'},other),null);
});
