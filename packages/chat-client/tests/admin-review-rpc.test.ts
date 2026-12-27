import test from 'node:test';
import assert from 'node:assert/strict';
import {adminSignupReviewPayload,decodeAdminSignupReviewPage,signupReviewScopes,type AdminSignupReviewQuery} from '../src/admin-review-rpc.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const query:AdminSignupReviewQuery={scope:'profile_identity',after:null,limit:2};
const profile=(n:number)=>({request_id:id(100+n),subject_id:id(n),company_id:null});
const company=(n:number)=>({request_id:id(100),subject_id:id(20),company_id:id(n)});
const page=(items:unknown[],next_after:string|null=null,scope:string='profile_identity')=>({scope,items,next_after});
test('payload pins one read endpoint and strips caller authority/URL fields',()=>{
 const built=adminSignupReviewPayload({...query,role:'admin',user_id:id(50),url:'https://invalid',approved:true} as AdminSignupReviewQuery);
 assert.equal(built.name,'admin_signup_review_page');assert.deepEqual(JSON.parse(built.body),{p_scope:query.scope,p_after:null,p_limit:2});assert(Object.isFrozen(built));
});
test('all scopes serialize bounded canonical query only',()=>{
 assert(Object.isFrozen(signupReviewScopes));
 for(const scope of signupReviewScopes)for(const limit of [1,20,50])assert.deepEqual(JSON.parse(adminSignupReviewPayload({scope,after:id(1),limit}).body),{p_scope:scope,p_after:id(1),p_limit:limit});
});
test('payload refuses invalid scopes, cursors and limits before any dispatch',()=>{
 for(const change of [{scope:'all'},{scope:'admin'},{after:''},{after:id(1).toUpperCase()+'f'},{after:undefined},{limit:0},{limit:51},{limit:1.5},{limit:NaN},{limit:Infinity},{limit:'20'}])assert.throws(()=>adminSignupReviewPayload({...query,...change} as AdminSignupReviewQuery),/^Error: Administrative review unavailable$/);
 assert.throws(()=>adminSignupReviewPayload(null as unknown as AdminSignupReviewQuery));
});
test('payload captures changing caller accessors once',()=>{
 let scopes=0,cursors=0,limits=0;
 const value={get scope(){scopes++;return scopes===1?'profile_identity':'admin';},get after(){cursors++;return cursors===1?null:'bad';},get limit(){limits++;return limits===1?2:500;}};
 assert.equal(adminSignupReviewPayload(value as AdminSignupReviewQuery).body,JSON.stringify({p_scope:'profile_identity',p_after:null,p_limit:2}));assert.deepEqual([scopes,cursors,limits],[1,1,1]);
});
test('profile pages use subject anchors and deeply immutable output',()=>{
 const decoded=decodeAdminSignupReviewPage(page([profile(1),profile(2)],id(2)),query);
 assert.deepEqual(decoded,{scope:'profile_identity',items:[{requestId:id(101),subjectId:id(1),companyId:null},{requestId:id(102),subjectId:id(2),companyId:null}],nextAfter:id(2)});
 assert(Object.isFrozen(decoded)&&Object.isFrozen(decoded.items)&&decoded.items.every(Object.isFrozen));
});
test('corporate scopes use company anchors and allow several companies for the same subject',()=>{
 for(const scope of ['company_registry','company_representation'] as const){
  const q={scope,after:id(1),limit:2},decoded=decodeAdminSignupReviewPage(page([company(2),company(3)],id(3),scope),q);
  assert.equal(decoded.items[0].companyId,id(2));assert.equal(decoded.nextAfter,id(3));
 }
});
test('empty and exhausted pages accept null cursor without inventing completion of registration',()=>{
 assert.deepEqual(decodeAdminSignupReviewPage(page([]),query),{scope:query.scope,items:[],nextAfter:null});
 assert.equal(decodeAdminSignupReviewPage(page([profile(2)]),query).nextAfter,null);
});
test('response refuses extra metadata including documents, notes and authority claims',()=>{
 for(const field of ['cpf','cnpj','email','private_notes','evidence_id','role','approved']){
  assert.throws(()=>decodeAdminSignupReviewPage({...page([]),[field]:'sentinel'},query));
  assert.throws(()=>decodeAdminSignupReviewPage(page([{...profile(1),[field]:'sentinel'}]),query));
 }
 const item={...profile(1),[Symbol('hidden')]:'sentinel'};assert.throws(()=>decodeAdminSignupReviewPage(page([item]),query));
});
test('response refuses wrong scopes, shapes and missing fields',()=>{
 for(const raw of [null,[],{},page([],null,'company_registry'),{scope:'profile_identity',items:[]},page([null]),page([[]]),page([{request_id:id(100),subject_id:id(1)}]),page([{...profile(1),request_id:'bad'}]),page([{...profile(1),subject_id:'bad'}])])assert.throws(()=>decodeAdminSignupReviewPage(raw,query));
});
test('scope and company relationship must match exactly',()=>{
 assert.throws(()=>decodeAdminSignupReviewPage(page([company(1)]),query));
 for(const scope of ['company_registry','company_representation'] as const)for(const company_id of [null,'bad',undefined])assert.throws(()=>decodeAdminSignupReviewPage(page([{...company(1),company_id}],null,scope),{...query,scope}));
});
test('response refuses unordered, duplicated or pre-cursor anchors',()=>{
 for(const items of [[profile(2),profile(1)],[profile(1),profile(1)]])assert.throws(()=>decodeAdminSignupReviewPage(page(items),query));
 assert.throws(()=>decodeAdminSignupReviewPage(page([profile(2)]),{...query,after:id(2)}));
 assert.throws(()=>decodeAdminSignupReviewPage(page([profile(1)]),{...query,after:id(2)}));
});
test('next cursor must be the final emitted anchor and requires a full bounded page',()=>{
 for(const raw of [page([profile(1)],id(1)),page([],id(1)),page([profile(1),profile(2)],id(1)),page([profile(1),profile(2)],id(3)),page([profile(1),profile(2)],'bad'),page([profile(1),profile(2),profile(3)])])assert.throws(()=>decodeAdminSignupReviewPage(raw,query));
});
