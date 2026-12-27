import test from 'node:test';import assert from 'node:assert/strict';
import {registrationAuthNotice} from '../src/registration-auth-notice.ts';
import {AUTH_ERROR_FALLBACK,publicAuthError} from '../../../packages/session/src/public-auth-error.ts';
const codes=['invalid_credentials','email_not_confirmed','otp_expired','over_request_rate_limit','over_email_send_rate_limit','weak_password','session_expired','session_not_found'] as const;

test('only null means no Auth notice',()=>{
 assert.equal(registrationAuthNotice(null),null);
 for(const value of [undefined,false,true,0,1,NaN,Infinity,0n,Symbol('fictitious-code'),''])assert.equal(registrationAuthNotice(value),AUTH_ERROR_FALLBACK);
});
for(const code of codes)test('admits only the exact canonical public text for '+code,()=>{
 const canonical=publicAuthError({code});assert.notEqual(canonical,AUTH_ERROR_FALLBACK);assert.equal(registrationAuthNotice(canonical),canonical);
});
test('public code names and private diagnostics cannot masquerade as public messages',()=>{
 for(const value of [...codes,'refresh_token_not_found','refresh_token_already_used','Private Auth diagnostic','subject=fictitious@example.invalid; private provider detail','{"code":"email_not_confirmed","message":"Private diagnostic"}'])assert.equal(registrationAuthNotice(value),AUTH_ERROR_FALLBACK);
 assert.equal(registrationAuthNotice(AUTH_ERROR_FALLBACK),AUTH_ERROR_FALLBACK);
});
test('leading/trailing whitespace, case, punctuation and added text are never normalized or forwarded',()=>{
 for(const code of codes){const canonical=publicAuthError({code});const variations=[' '+canonical,canonical+' ',canonical+'\n','\t'+canonical,'\u00a0'+canonical,canonical+'\u200b',canonical.toLowerCase(),canonical.toUpperCase(),canonical+' Private diagnostic',canonical.slice(0,-1)];
  const decomposed=canonical.normalize('NFD');if(decomposed!==canonical)variations.push(decomposed);
  for(const value of variations)assert.equal(registrationAuthNotice(value),AUTH_ERROR_FALLBACK);
 }
});
test('objects, arrays and boxed public strings always become the fixed fallback',()=>{
 const canonical=publicAuthError({code:'email_not_confirmed'});
 for(const value of [{error:canonical},{message:canonical},{code:'email_not_confirmed'},[canonical],new String(canonical),new Error(canonical),Object.create(null),new Date(0),Promise.resolve(canonical),()=>canonical])assert.equal(registrationAuthNotice(value),AUTH_ERROR_FALLBACK);
});
test('malicious getters and coercion hooks are never read or invoked',()=>{
 let reads=0;const unknown=Object.create(null);
 for(const key of ['error','message','code','toString','valueOf'])Object.defineProperty(unknown,key,{get(){reads++;throw Error('Fictitious getter must not run');}});
 Object.defineProperty(unknown,Symbol.toPrimitive,{get(){reads++;throw Error('Fictitious coercion must not run');}});
 assert.equal(registrationAuthNotice(unknown),AUTH_ERROR_FALLBACK);assert.equal(reads,0);
});
test('proxy traps and a revoked proxy do not escape or reveal their target',()=>{
 let traps=0;const malicious=new Proxy({},{get(){traps++;throw Error('Fictitious trap');},ownKeys(){traps++;throw Error('Fictitious trap');},getPrototypeOf(){traps++;throw Error('Fictitious trap');}});
 assert.equal(registrationAuthNotice(malicious),AUTH_ERROR_FALLBACK);assert.equal(traps,0);
 const revoked=Proxy.revocable({},{});revoked.revoke();assert.doesNotThrow(()=>registrationAuthNotice(revoked.proxy));assert.equal(registrationAuthNotice(revoked.proxy),AUTH_ERROR_FALLBACK);
});
test('projection is stateless across null, admitted, rejected and repeated messages',()=>{
 const one=publicAuthError({code:'over_request_rate_limit'}),two=publicAuthError({code:'session_expired'});
 assert.deepEqual([one,null,'Private diagnostic',two,one].map(registrationAuthNotice),[one,null,AUTH_ERROR_FALLBACK,two,one]);
});
