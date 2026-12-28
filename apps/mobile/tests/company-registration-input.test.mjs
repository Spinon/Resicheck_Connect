import test from 'node:test';
import assert from 'node:assert/strict';
import {createIdentifierEditor, editRegistrationInput, formatRegistrationIdentifier} from '../src/registration-identifiers.ts';
import {createCompanyPreviewDraft,matchesLegalSpelling} from '../src/company-preview-draft.ts';
import {createCompanyRegistryBinding} from '../src/company-registry-binding.ts';
import {createOnboardingAdapter} from '../src/onboarding-adapter.ts';
import {validateCompany,validateProfile} from '../src/registration-forms.ts';

const raw='12ABC34501DE35', masked='12.ABC.345/01DE-35';
for(const android of [true,false]){
 test('CNPJ '+(android?'Android':'Web')+' keeps preview and submission aligned throughout an edit',()=>{
  const draft=createCompanyPreviewDraft({cnpj:'',name:'Exemplo',address:'',phone:''});
  let editor=createIdentifierEditor();
  function edit(text){
   const next=editRegistrationInput('cnpj',editor,text,android);
   editor=next.editor;
   if(android) assert.equal(editor.text,text);
   const cnpj=formatRegistrationIdentifier('cnpj',editor.text);
   assert.equal(cnpj,next.formatted);
   draft.edit('cnpj',next.formatted);
   const capture=draft.begin();
   const form=validateCompany({...draft.values(),cnpj,tradeName:''});
   assert.equal(capture?.cnpj,form.ok?form.value.cnpj:undefined);
   return capture?.cnpj;
  }
  for(const digit of raw)edit(editor.text+digit);
  assert.equal(formatRegistrationIdentifier('cnpj',editor.text),masked);
  assert.equal(draft.begin()?.cnpj,raw);
  assert.equal(edit(editor.text.slice(0,-1)),undefined);
  assert.equal(edit(editor.text+'5'),raw);
  assert.equal(edit(''),undefined);
  assert.equal(edit(masked.toLowerCase()),raw);
  assert.equal(edit(raw+'0'),undefined);
  assert.equal(edit(raw+'!'),undefined);
  assert.equal(edit(raw),raw);
  // An intermediate native event can carry only part of the mask.
  assert.equal(edit('12.ABC34501DE35'),raw);
 });
}

for(const android of [true,false])test('CPF '+(android?'Android':'Web')+' typed or pasted reaches the server as the same 11 digits',()=>{
 for(const steps of [[...'12345678909'],['12345678909'],['123.456.789-09'],['123.','456789','-09']]){
  let editor=createIdentifierEditor();
  for(const step of steps){
   const text=editor.text+step;editor=editRegistrationInput('cpf',editor,text,android).editor;
   // Android keeps the native text while typing, so the caret cannot jump.
   if(android)assert.equal(editor.text,text);
  }
  assert.deepEqual(validateProfile({name:'Ana',cpf:formatRegistrationIdentifier('cpf',editor.text)}),{ok:true,value:{name:'Ana',cpf:'12345678909'}});
 }
});

const official='ACAO SERVICOS MEDICOS LTDA';
test('APP-289: official spelling can omit accents and cedilla, in NFC or NFD',()=>{
 for(const name of ['Ação Serviços Médicos Ltda','   AÇÃO   SERVIÇOS MÉDICOS LTDA  ','Ação Serviços Médicos Ltda'.normalize('NFD')]){
  assert.equal(matchesLegalSpelling(name,official),true);
  assert.equal(matchesLegalSpelling(official,name),true);
 }
 assert.equal(matchesLegalSpelling('São João Açúcar','SAO JOAO ACUCAR'),true);
});
test('APP-289: no fuzzy match, substitution of trade names or loss of suffix/punctuation',()=>{
 for(const name of ['ACAO SERVICOS MEDICOS','ACAO SERVICOS MEDICOS S/A','ACAO SERVICOS MEDICOS LTDA.','ACAO MEDICOS SERVICOS LTDA','ACAO SERVICOS MEDICOS 2 LTDA','ACAO\tSERVICOS MEDICOS LTDA','Clínica Ágil','']){
  assert.equal(matchesLegalSpelling(name,official),false);
 }
});
test('APP-289: a stale preview cannot substitute the legal name of a different company',()=>{
 const manual='Ação Serviços Médicos Ltda';
 const draft=createCompanyPreviewDraft({cnpj:raw,name:manual,address:'',phone:''});
 const preview={state:'found',cnpj:raw,suggestions:{name:official},registrationStatus:2,datasetMonth:'2026-12',representationVerified:false};
 const capture=draft.begin();
 assert.throws(()=>draft.apply(capture,{...preview,cnpj:'QA286APK000131'}));
 assert.equal(draft.officialName(),null);
 draft.apply(capture,preview);
 assert.equal(draft.officialName(),official);
 assert.equal(draft.values().name,manual);
 draft.edit('cnpj',masked);
 assert.equal(draft.officialName(),official);
 draft.edit('cnpj','QA286APK000131');
 assert.equal(draft.officialName(),null);
 assert.equal(draft.apply(capture,preview).accepted,false);
 const current=draft.begin();
 draft.apply(current,{state:'not-found',cnpj:'QA286APK000131'});
 assert.equal(draft.officialName(),null);
 assert.equal(draft.values().name,manual);
});

const uuid=n=>'c0000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('only the acknowledged request can initiate the next step, never a foreign or uncertain reply',async()=>{
 for(const reply of [null,uuid(2),uuid(3)]){
  const adapter=createOnboardingAdapter({userId:uuid(1),sessionKey:'qa',onboarding:async()=>{
   if(reply===null)throw Error('ack lost');
   return {error:null,data:{request_id:reply,company_id:uuid(5),name:official,address:'',phone:'',registration_state:'pending',representation_state:'unconfirmed'}};
  }},()=>uuid(2));
  assert.equal(adapter.confirmedCompanyRequestId(),null);
  const submit=adapter.requestCompany({cnpj:raw,name:official,address:'',phone:''},new AbortController().signal);
  if(reply===uuid(2))await submit;
  else await assert.rejects(submit);
  assert.equal(adapter.confirmedCompanyRequestId(),reply===uuid(2)?reply:null);
 }
});
test('the submitted request is checked once, opening a saved request only reads and a changed lease cannot continue',async()=>{
 const calls=[],subscribe=()=>()=>{},rows=[uuid(3),uuid(4)];
 const lease={userId:uuid(1),sessionKey:'qa',companyRegistry:async({name,params})=>{
  calls.push([name,params.p_request]);
  return {error:null,data:{request_id:params.p_request,state:'pending'}};
 }};
 let active=lease;
 const state={scopeKey:'scope',stage:'status',busy:false,profile:{kind:'profile',state:'approved',identity:'unconfirmed'},
  companyRequestIds:rows,companies:rows.map(()=>({name:'Nome comum',state:'pending',representation:'unconfirmed'}))};
 const authView={status:'authenticated'};
 const binding=createCompanyRegistryBinding({enabled:true,createId:()=>uuid(9),now:Date.now,schedule:()=>()=>{},timeoutMs:5000,app:{
  auth:{snapshot:()=>authView,subscribe,currentLease:()=>active},registration:{snapshot:()=>state,subscribe}
 }});
 try{
  assert.equal(binding.checkSubmitted(uuid(8)),false);
  assert.equal(binding.checkSubmitted(rows[1]),true);
  binding.checkSubmitted(rows[1]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[['request_company_registry_check',rows[1]]]);
  assert.equal(binding.select(rows[0]),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls[1],['my_company_registry_check',rows[0]]);
  active={...lease,sessionKey:'other'};
  assert.equal(binding.checkSubmitted(rows[1]),false);
  assert.equal(calls.length,2);
 }finally{binding.close();}
});
