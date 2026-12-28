import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProfile,projectProfileStatus} from '../src/registration-forms.ts';
import {createOnboardingAdapter} from '../src/onboarding-adapter.ts';
import {profileAllowsMembership} from '../src/registration-membership-gate.ts';
import {onboardingPayload} from '../../../packages/chat-client/src/onboarding-rpc.ts';

const user='20261214-0000-4000-8000-000000000001';
const request='20261214-0000-4000-8000-000000000002';
test('every new account and correction needs a complete CPF',()=>{
 assert.deepEqual(validateProfile({name:'  Ana ',cpf:'123.456.789-09'}),{ok:true,value:{name:'Ana',cpf:'12345678909'}});
 for(const input of [{name:' ',cpf:'12345678909'},{name:'Ana',cpf:''},{name:'Ana',cpf:'12345678900'},{name:'Ana',cpf:'11111111111'}])assert(!validateProfile(input).ok);
 const params={p_request:request,p_name:'Ana',p_cpf:'12345678909'};
 assert.deepEqual(JSON.parse(onboardingPayload({name:'register_profile',params}).body),params);
 for(const p_cpf of ['','123']){
  assert.throws(()=>onboardingPayload({name:'register_profile',params:{...params,p_cpf}}));
  assert.throws(()=>onboardingPayload({name:'resubmit_profile',params:{...params,p_cpf,p_previous:user}}));
 }
});
test('a refusal is told apart from a lost answer and allows another CPF',async()=>{
 const sent:string[]=[];let answer:unknown={registration_state:'not_started'};
 const adapter=createOnboardingAdapter({userId:user,sessionKey:'s',close(){},onboarding:async command=>{
  sent.push(JSON.stringify(command));if(answer===null)throw Error('offline');return{data:answer,error:null};
 }},()=>request);
 const signal=new AbortController().signal,send=(cpf:string)=>adapter.registerProfile({name:'Ana',cpf},signal);
 await assert.rejects(send('12345678909'));assert.equal(adapter.profileRequestRefused(),true);
 answer=null;await assert.rejects(send('12345678909'));assert.equal(adapter.profileRequestRefused(),false);
 answer={profile_id:user,display_name:'Ana',registration_state:'approved',identity_state:'unconfirmed',identity_verified:false};
 assert.equal((await send('01234567890')).kind,'profile');assert.equal(adapter.profileRequestRefused(),false);
 assert.equal(sent.length,3);
 await assert.rejects(send(''));assert.equal(sent.length,3);
});
test('badge needs an explicit server verdict and is never an access grant',()=>{
 const get=(state:string,identity:string,proof?:unknown)=>projectProfileStatus({
    profile_id:user,display_name:'Ana',registration_state:state,identity_state:identity,identity_verified:proof
 },user);
 for(const [state,identity,proof,badge,enter] of [
    ['approved','unconfirmed',false,false,true],['approved','unconfirmed',true,false,true],
    ['approved','confirmed',undefined,false,true],['approved','confirmed','true',false,true],
    ['approved','confirmed',true,true,true],['pending','confirmed',true,false,false],
    ['approved','disputed',true,false,false],['rejected','unconfirmed',false,false,false]
 ] as const){
   const p=get(state,identity,proof);
   assert.equal(p?.kind,'profile');
   assert.equal(p.verified===true,badge);
   assert.equal(profileAllowsMembership(p),enter);
   assert.equal(p.chatAllowed,false);
 }
});
