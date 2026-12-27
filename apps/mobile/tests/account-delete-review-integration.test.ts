import test from 'node:test';import assert from 'node:assert/strict';
import {assessAccountDeletionReview,ACCOUNT_DELETION_REVIEW_CATEGORIES as C} from '../../../packages/access/src/account-deletion-review.ts';
import {createAccountDeleteIntent} from '../src/account-delete-intent.ts';
const id=(n:number)=>'e6000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('coherence assessment cannot replace an authenticated versioned preflight or dispatch deletion',async()=>{for(const reviewed of [true,false]){
 const subject=id(1),session=Object.freeze({subjectId:subject,sessionKey:'synthetic-lease'}),expected={subjectId:subject,inventoryRevision:'inventory_1',policyVersion:'synthetic_policy_1'};
 const inventory={schemaVersion:1,subjectId:subject,revision:expected.inventoryRevision,policyVersion:expected.policyVersion,observedAt:900,expiresAt:3000,complete:true,scope:'own-associated-data-all-company-contexts-separate',sharedContentReviewed:true,otherSubjectsProtected:true,management:'not-manager',referencesReviewed:true,storageReviewed:true,restoreReviewed:true,sessionsReviewed:true,categories:C.map(category=>({category,presence:category==='account-access'?'present':'absent'}))};
 const policy={schemaVersion:1,version:expected.policyVersion,scope:'account-and-associated-data',reviewed,reviewRef:'synthetic_review',expiresAt:3000,rules:C.map(category=>({category,action:'remove',reviewRef:'synthetic_review',rationaleRef:'synthetic_rationale',retention:null}))};
 const assessment=assessAccountDeletionReview(expected,inventory,policy,1000);assert.equal(assessment.status,reviewed?'impact-reviewed':'review-blocked');assert.equal(assessment.canConfirmDeletion,false);
 let preflights=0,commits=0;
 const intent=createAccountDeleteIntent({session:{current:()=>session,subscribe:()=>()=>{}},createId:()=>id(2),now:()=>1000,schedule:(fn,ms)=>{const t=setTimeout(fn,ms);return()=>clearTimeout(t);},timeoutMs:100,freshnessMs:500,
  reauthenticate:async ctx=>({...ctx,purpose:'account-login-deletion',proofId:id(3),issuedAt:1000,expiresAt:2000}),
  // Deliberately incorrect wiring: the pure assessment is NOT a server plan.
  preflight:async()=>{preflights++;return assessment as never;},
  commit:async()=>{commits++;throw Error('No destructive implementation exists');}});
 try{assert(intent.begin());assert.equal(await intent.reauthenticate('synthetic-password','synthetic-password'),false);assert.equal(intent.snapshot().stage,'failed');assert.equal(preflights,1);assert.equal(commits,0);assert.equal(await intent.confirm({phrase:'EXCLUIR MINHA CONTA',planId:id(4),revision:'r1',policyVersion:expected.policyVersion,acknowledgeRetainedRecords:true}),false);assert.equal(commits,0);}finally{intent.dispose();}
}});
