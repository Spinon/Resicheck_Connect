import test from 'node:test';import assert from 'node:assert/strict';
import {companySearchKey} from '../src/company-search-key.ts';
import {createMembershipDirectory,membershipPayload} from '../src/membership-directory.ts';
test('Portuguese canonical forms and ASCII case compare without changing the original input',()=>{
 const name='Clínica Coração';assert.equal(companySearchKey(name),'clinica coracao');assert.equal(companySearchKey(name.normalize('NFD')),'clinica coracao');assert.equal(companySearchKey('CLÍNICA CORAÇÃO'),'clinica coracao');assert.equal(name,'Clínica Coração');
});
test('comparison does not turn literal punctuation into patterns or transliterate unrelated letters',()=>{
 for(const text of ['%%','__','ø','ł'])assert.equal(companySearchKey(text),text);assert.equal(companySearchKey("' OR true --"),"' or true --");
});
test('invalid normalized queries never reach the RPC; valid query spelling stays intact',async()=>{
 let calls=0,query:string|null=null;
 const api=createMembershipDirectory({rpc:async c=>{calls++;query=c.params.p_query;return{data:{items:[],has_more:false,next_cursor:null},error:null};},current:()=>true,schedule:()=>()=>{},timeoutMs:1000});
 for(const text of ['\u0301\u0302','a\u0301','a\u0301\u0302'])assert.deepEqual(await api.searchCompanies(text),{ok:false,code:'INVALID_INPUT'});
 assert.equal(calls,0);assert((await api.searchCompanies('Clínica')).ok);assert.equal(query,'Clínica');assert.equal(calls,1);api.close();
});
test('payload continues to reject unpaired surrogates and project only declared query fields',()=>{
 assert.throws(()=>membershipPayload({name:'search_connect_companies',params:{p_query:'ab\ud800',p_after:null}}));
 assert.deepEqual(membershipPayload({name:'search_connect_companies',params:{p_query:'clínica',p_after:null,role:'manager'}}),{name:'search_connect_companies',params:{p_query:'clínica',p_after:null}});
});
