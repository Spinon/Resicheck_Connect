import test from 'node:test';import assert from 'node:assert/strict';
import {signupReviewPayload,decodeIdentityRenewal,decodeIdentityRenewalReceipt,type SignupReviewCommand} from '../src/signup-review-rpc.ts';
import {createSessionRpcTransport} from '../src/session-rpc.ts';
const user='00000000-0000-4000-8000-000000000001',request='00000000-0000-4000-8000-000000000002',evidence='00000000-0000-4000-8000-000000000003',operation='00000000-0000-4000-8000-000000000004',other='00000000-0000-4000-8000-000000000005';
const read:SignupReviewCommand={name:'my_identity_renewal',params:{p_request:request}},renew:SignupReviewCommand={name:'renew_profile_identity',params:{p_request:request,p_cpf:'01234567890',p_evidence:evidence,p_operation:operation}};
const expiry='2026-11-09T20:00:00.123456+00:00',signal=()=>new AbortController().signal;
test('user renewal payload admits two fixed routes and strips caller authority',()=>{
 for(const command of [read,renew]){const p=signupReviewPayload({...command,params:{...command.params,p_subject:other,role:'admin',approved:true,identity_state:'confirmed'}} as unknown as SignupReviewCommand);assert.equal(p.name,command.name);assert.deepEqual(JSON.parse(p.body),command.params);}
 assert.throws(()=>signupReviewPayload({name:'attest_identity_renewal',params:{}} as unknown as SignupReviewCommand));
 for(const p_cpf of ['012.345.678-90','short',123])assert.throws(()=>signupReviewPayload({...renew,params:{...renew.params,p_cpf}} as unknown as SignupReviewCommand));
});
test('renewal projection admits current/waiting without authority and exact own-bound ready reference',()=>{
 for(const state of ['current','waiting'] as const){assert.deepEqual(decodeIdentityRenewal({request_id:request,state},request),{requestId:request,state});assert.throws(()=>decodeIdentityRenewal({request_id:request,state,evidence_id:evidence},request));}
 assert.deepEqual(decodeIdentityRenewal({request_id:request,state:'ready',evidence_id:evidence,expires_at:expiry},request),{requestId:request,state:'ready',evidenceId:evidence,expiresAt:expiry});
});
test('renewal decoder rejects foreign, malformed, partial and over-disclosing responses',()=>{
 const ready={request_id:request,state:'ready',evidence_id:evidence,expires_at:expiry};
 for(const raw of [null,[],{...ready,request_id:other},{...ready,evidence_id:'bad'},{...ready,expires_at:'bad'},{request_id:request,state:'ready'},{request_id:request,state:'approved'},{...ready,cpf:'private'},{...ready,grant_generation:other},{...ready,account_state:'active'}])assert.throws(()=>decodeIdentityRenewal(raw,request));
});
test('renewal receipt is historical and operation-bound without an account or company state',()=>{
 const raw={request_id:request,operation_id:operation,decision:'renewed',decision_recorded_at:expiry,historical:true,replayed:false};
 for(const replayed of [false,true])assert.deepEqual(decodeIdentityRenewalReceipt({...raw,replayed},request,operation),{requestId:request,operationId:operation,decision:'renewed',decisionRecordedAt:expiry,historical:true,replayed});
 for(const value of [{...raw,request_id:other},{...raw,operation_id:other},{...raw,decision:'approved'},{...raw,historical:false},{...raw,replayed:'false'},{...raw,decision_recorded_at:'bad'},{...raw,account_state:'active'}])assert.throws(()=>decodeIdentityRenewalReceipt(value,request,operation));
});
test('opt-in user renewal RPCs reuse one verified session and never admit reviewer attestation',async()=>{
 const calls:{url:string;init:RequestInit}[]=[],timers=new Set<()=>void>();
 const transport=createSessionRpcTransport({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',publishableKey:'sb_publishable_synthetic',enableSignupReview:true,now:()=>1000,timeoutMs:100,schedule:fn=>{timers.add(fn);return()=>{timers.delete(fn);};},fetch:async(url,init)=>{calls.push({url:String(url),init:init!});return Response.json(String(url).endsWith('/auth/v1/user')?{id:user,role:'authenticated'}:{request_id:request,state:'waiting'});}});
 const bound=await transport.bindSession({userId:user,sessionKey:'renewal-synthetic',accessToken:'synthetic.renewal.jwt',expiresAt:5000});assert(bound.ok&&bound.value.signupReview);
 for(const command of [read,renew]){assert.equal((await bound.value.signupReview(command,signal())).error,null);const call=calls.at(-1)!;assert.equal(call.url,'https://abcdefghijklmnopqrst.supabase.co/rest/v1/rpc/'+command.name);assert.equal((call.init.headers as Record<string,string>).Authorization,'Bearer synthetic.renewal.jwt');assert.deepEqual(JSON.parse(call.init.body as string),command.params);}
 const before=calls.length;await assert.rejects(bound.value.signupReview({name:'attest_identity_renewal',params:{}} as unknown as SignupReviewCommand,signal()),/^Error: Session transport unavailable$/);assert.equal(calls.length,before);assert.equal(calls.filter(c=>c.url.endsWith('/auth/v1/user')).length,1);
 transport.signOut();assert.equal((await bound.value.signupReview(renew,signal())).error?.code,'42501');assert.equal(calls.length,before);assert.equal(timers.size,0);
});
