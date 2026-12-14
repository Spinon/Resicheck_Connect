import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEmailProfile,validateProfile,projectProfileStatus} from '../src/registration-forms.ts';
import {profileAllowsMembership} from '../src/registration-membership-gate.ts';
import {onboardingPayload} from '../../../packages/chat-client/src/onboarding-rpc.ts';

const user='20261214-0000-4000-8000-000000000001';
const request='20261214-0000-4000-8000-000000000002';
test('name only for the first login, never for a CPF correction',()=>{
 assert.deepEqual(validateEmailProfile('  Ana '),{ok:true,value:{name:'Ana',cpf:''}});
 assert(!validateEmailProfile(' ').ok);
 assert(!validateProfile({name:'Ana',cpf:''}).ok);
 const params={p_request:request,p_name:'Ana',p_cpf:''};
 assert.deepEqual(JSON.parse(onboardingPayload({name:'register_profile',params}).body),params);
 assert.throws(()=>onboardingPayload({name:'resubmit_profile',params:{...params,p_previous:user}}));
 assert.throws(()=>onboardingPayload({name:'register_profile',params:{...params,p_cpf:'123'}}));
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
