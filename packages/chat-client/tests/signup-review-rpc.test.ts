import test from 'node:test';
import assert from 'node:assert/strict';
import {signupReviewPayload,decodeProfileReview,decodeCompanyReview,decodeCompanyReviewReceipt,type SignupReviewCommand} from '../src/signup-review-rpc.ts';
import {createSessionRpcTransport} from '../src/session-rpc.ts';
const user='00000000-0000-4000-8000-000000000001',request='00000000-0000-4000-8000-000000000002',evidence='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
const read:SignupReviewCommand={name:'my_profile_review',params:{p_request:request}};
const profile:SignupReviewCommand={name:'finalize_profile_registration',params:{p_request:request,p_cpf:'01234567890',p_evidence:evidence,p_operation:other}};
const company:SignupReviewCommand={name:'finalize_company_registration',params:{p_request:request,p_registry_evidence:evidence,p_representation_evidence:other,p_operation:user}};
const projectUrl='https://abcdefghijklmnopqrst.supabase.co';
function setup(enable=false){
 const calls:{url:string;init:RequestInit}[]=[],jobs=new Set<()=>void>();let reply=async()=>Response.json({request_id:request,state:'waiting'}),at=1000;
 const transport=createSessionRpcTransport({projectUrl,publishableKey:'sb_publishable_synthetic',now:()=>at,timeoutMs:200,enableSignupReview:enable,schedule:fn=>{jobs.add(fn);return()=>{jobs.delete(fn);};},fetch:async(url,init)=>{calls.push({url:String(url),init:init!});return String(url).endsWith('/auth/v1/user')?Response.json({id:user,role:'authenticated'}):reply();}});
 return {transport,calls,jobs,setReply:(fn:typeof reply)=>{reply=fn;},expire:()=>{at=30001;},bind:()=>transport.bindSession({userId:user,sessionKey:'synthetic-review',accessToken:'synthetic.jwt.value',expiresAt:30000})};
}
const signal=()=>new AbortController().signal;
test('review transport absent by default; delivered consumers cannot accidentally call candidate',async()=>{
 const s=setup(),b=await s.bind();assert(b.ok);assert.equal(b.value.signupReview,undefined);assert.equal(s.calls.length,1);s.transport.signOut();assert.equal(s.jobs.size,0);
});
test('enabled applicant endpoints use pinned session and strip all caller authority claims',async()=>{
 const s=setup(true),b=await s.bind();assert(b.ok&&b.value.signupReview);
 for(const command of [read,profile,company]){
  await b.value.signupReview({...command,params:{...command.params,user_id:other,role:'admin',approved:true}} as unknown as SignupReviewCommand,signal());
  const c=s.calls.at(-1)!;assert.equal(c.url,projectUrl+'/rest/v1/rpc/'+command.name);assert.equal(c.init.method,'POST');assert.equal((c.init.headers as Record<string,string>).Authorization,'Bearer synthetic.jwt.value');
  assert.deepEqual(JSON.parse(c.init.body as string),command.params);
 }
 s.transport.signOut();
});
test('review allowlist denies attestation, arbitrary approval, malformed CPF and identical company proofs before dispatch',async()=>{
 const s=setup(true),b=await s.bind();assert(b.ok&&b.value.signupReview);
 for(const bad of [
  {name:'attest_profile_identity',params:read.params},{name:'signup_approve_profile',params:profile.params},
  {name:'../private',params:read.params},{name:'my_profile_review',params:{p_request:'invalid'}},
  {...profile,params:{...profile.params,p_cpf:'012.345.678-90'}},
  {...company,params:{...company.params,p_representation_evidence:evidence}},
 ])await assert.rejects(b.value.signupReview(bad as SignupReviewCommand,signal()),/Session transport unavailable/);
 assert.equal(s.calls.length,1);s.transport.signOut();
});
test('projection reads the endpoint and params once; changing getters cannot replace the checked payload',()=>{
 for(const command of [read,profile,company]){
  const expected=signupReviewPayload(command),counts=new Map<string,number>(),params={};
  for(const [k,v] of Object.entries(command.params))Object.defineProperty(params,k,{get(){const n=(counts.get(k)??0)+1;counts.set(k,n);return n===1?v:'changed';}});
  let nr=0,pr=0;const actual=signupReviewPayload({get name(){return ++nr===1?command.name:'attest_profile_identity';},get params(){pr++;return params;}} as SignupReviewCommand);
  assert.deepEqual(actual,expected);assert.equal(nr,1);assert.equal(pr,1);assert([...counts.values()].every(n=>n===1));
 }
});
test('old leases, account rebinding and expiry cannot dispatch candidate calls under newer credentials',async()=>{
 const s=setup(true),first=await s.bind(),second=await s.bind();assert(first.ok&&second.ok&&first.value.signupReview&&second.value.signupReview);
 const count=s.calls.length;assert.deepEqual(await first.value.signupReview(read,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,count);
 first.value.close();assert.equal((await second.value.signupReview(read,signal())).error,null);
 s.expire();const before=s.calls.length;assert.deepEqual(await second.value.signupReview(read,signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,before);
});
test('in-flight result is discarded after logout; no automatic write retry',async()=>{
 const s=setup(true),b=await s.bind();assert(b.ok&&b.value.signupReview);let finish!:(r:Response)=>void;s.setReply(()=>new Promise(r=>{finish=r;}));
 const p=b.value.signupReview(profile,signal());await Promise.resolve();s.transport.signOut();finish(Response.json({state:'approved'}));await assert.rejects(p,/Session transport unavailable/);assert.equal(s.calls.length,2);
});
test('caller abort blocks dispatch and interrupted finalization is never retried automatically',async()=>{
 const s=setup(true),b=await s.bind();assert(b.ok&&b.value.signupReview);const ac=new AbortController();ac.abort();await assert.rejects(b.value.signupReview(profile,ac.signal));assert.equal(s.calls.length,1);s.transport.signOut();
});
test('network loss means unknown write outcome and never success or automatic retry',async()=>{
 const s=setup(true),b=await s.bind();assert(b.ok&&b.value.signupReview);s.setReply(async()=>{throw Error('private diagnostic');});await assert.rejects(b.value.signupReview(profile,signal()),/^Error: Session transport unavailable$/);assert.equal(s.calls.length,2);s.transport.signOut();
});
test('authorization denial closes candidate and other lease surfaces without diagnostics',async()=>{
 const s=setup(true),b=await s.bind();assert(b.ok&&b.value.signupReview);s.setReply(async()=>Response.json({code:'42501',message:'private proof'},{status:403}));assert.deepEqual(await b.value.signupReview(read,signal()),{data:null,error:{code:'42501'}});
 const n=s.calls.length;assert.deepEqual(await b.value.onboarding({name:'my_profile_registration'},signal()),{data:null,error:{code:'42501'}});assert.equal(s.calls.length,n);assert.equal(s.jobs.size,0);
});
test('safe SQL codes/rate limits projected, private diagnostic fields discarded',async()=>{
 const s=setup(true),b=await s.bind();assert(b.ok&&b.value.signupReview);
 for(const [status,code,expected] of [[400,'P0001','P0001'],[409,'40001','40001'],[400,'private','UNCLASSIFIED'],[429,'private','RATE_LIMITED']] as const){s.setReply(async()=>Response.json({code,message:'private'},{status}));assert.deepEqual(await b.value.signupReview(read,signal()),{data:null,error:{code:expected}});}
 s.transport.signOut();
});
test('own-review decoder allows only request-bound state and minimal current proof reference',()=>{
 assert.deepEqual(decodeProfileReview({request_id:request,state:'waiting'},request),{requestId:request,state:'waiting'});
 assert.deepEqual(decodeProfileReview({request_id:request,state:'complete'},request),{requestId:request,state:'complete'});
 assert.deepEqual(decodeProfileReview({request_id:request,state:'ready',evidence_id:evidence,expires_at:'2026-11-09T17:00:00+00:00'},request),{requestId:request,state:'ready',evidenceId:evidence,expiresAt:'2026-11-09T17:00:00+00:00'});
 for(const raw of [{request_id:other,state:'ready',evidence_id:evidence,expires_at:'2026-11-09T17:00:00Z'},{request_id:request,state:'waiting',cpf:'synthetic'}, {request_id:request,state:'ready',evidence_id:evidence,expires_at:'invalid'},{request_id:request,state:'approved'},null])assert.throws(()=>decodeProfileReview(raw,request));
});
test('company decision is historical, bound to own request and operation, and never current access',()=>{
 const raw={operation_id:user,request_id:request,company_id:other,decision:'approved',decision_recorded_at:'2026-11-09T17:00:00+00:00',historical:true,replayed:true};
 const receipt=decodeCompanyReviewReceipt(raw,request,user);assert.equal(receipt.historical,true);assert.equal(receipt.replayed,true);assert.equal(Object.hasOwn(receipt,'active'),false);
 for(const v of [{...raw,request_id:other},{...raw,operation_id:other},{...raw,historical:false},{...raw,active:true},{...raw,decision_recorded_at:'invalid'}])assert.throws(()=>decodeCompanyReviewReceipt(v,request,user));
});

test('company own-review uses the same opt-in pinned transport and strips authority fields',async()=>{
 const s=setup(true),b=await s.bind();assert(b.ok&&b.value.signupReview);
 await b.value.signupReview({name:'my_company_review',params:{p_request:request,user_id:other,approved:true}} as unknown as SignupReviewCommand,signal());
 assert.equal(s.calls.at(-1)?.url,projectUrl+'/rest/v1/rpc/my_company_review');assert.deepEqual(JSON.parse(s.calls.at(-1)?.init.body as string),{p_request:request});s.transport.signOut();
});
test('corporate review decoder requires two distinct own-bound proofs and hides partial/historical references',()=>{
 const ready={request_id:request,state:'ready',registry_evidence_id:evidence,representation_evidence_id:other,expires_at:'2026-11-09T18:00:00.123456+00:00'};
 assert.deepEqual(decodeCompanyReview(ready,request),{requestId:request,state:'ready',registryEvidenceId:evidence,representationEvidenceId:other,expiresAt:ready.expires_at});
 assert.deepEqual(decodeCompanyReview({request_id:request,state:'complete'},request),{requestId:request,state:'complete'});
 for(const raw of [{...ready,request_id:other},{...ready,representation_evidence_id:evidence},{...ready,representation_evidence_id:null},{...ready,private_notes:'private'},{request_id:request,state:'waiting',registry_evidence_id:evidence},{request_id:request,state:'complete',registry_evidence_id:evidence},{...ready,expires_at:'1'}])assert.throws(()=>decodeCompanyReview(raw,request));
});
