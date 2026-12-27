import test,{after,before} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MIGRATION,source,startStack,syntheticCpf} from './stack.mjs';

const REFUSED={registration_state:'not_started'};
const register=(person,cpf,request=randomUUID(),name='Pessoa Teste')=>person.rpc('register_profile',{p_request:request,p_name:name,p_cpf:cpf});
const opened=reply=>reply.status===200&&reply.body.registration_state==='approved';
let qa;
before(async()=>{qa=await startStack();});
after(async()=>{await qa?.stop();});
const count=(sql,on=qa)=>Number(on.query('select count(*) from '+sql,'supabase_admin'));

test('a new account needs a CPF and opens at once, with no review',async()=>{
 const person=await qa.person();
 for(const cpf of ['','123','12345678900'])assert.equal((await register(person,cpf)).status,400);
 assert.equal(count(`public.profiles where id='${person.id}'`),0);
 const cpf=syntheticCpf(),request=randomUUID(),first=await register(person,cpf,request);
 assert(opened(first));assert.equal(first.body.identity_state,'unconfirmed');
 assert.equal(count(`private.accounts where user_id='${person.id}' and state='active'`),1);
 // The next step works while the CPF is still an unverified claim.
 const company=await person.rpc('request_company',{p_request:randomUUID(),p_name:'Empresa Teste',p_address:'',p_phone:'',p_cnpj:'11222333000181'});
 assert.equal(company.status,200);assert.equal(company.body.registration_state,'pending');
 // A repeated request after a lost answer returns the same account.
 assert.deepEqual((await register(person,cpf,request)).body,first.body);
 assert.equal((await register(person,syntheticCpf(),request)).status,400);
});

test('a second account with the same CPF is refused and leaves nothing behind',async()=>{
 const cpf=syntheticCpf(),[owner,other]=[await qa.person(),await qa.person()],request=randomUUID();
 assert(opened(await register(owner,cpf)));
 const refused=await register(other,cpf,request);
 assert.equal(refused.status,200);assert.deepEqual(refused.body,REFUSED);
 for(const table of ['public.profiles where id','private.accounts where user_id','private.hmac_model_pending where subject','private.profile_registrations where user_id'])assert.equal(count(`${table}='${other.id}'`),0);
 assert.deepEqual((await other.rpc('my_profile_registration')).body,REFUSED);
 assert(opened(await register(other,syntheticCpf(),request)));
});

test('simultaneous signups with one CPF open exactly one account',async()=>{
 for(let round=0;round<5;round++){
  const cpf=syntheticCpf(),people=await Promise.all(Array.from({length:8},()=>qa.person()));
  const replies=await Promise.all(people.map(p=>register(p,cpf)));
  assert.equal(replies.filter(opened).length,1);
  const ids=people.map(p=>`'${p.id}'`).join();
  assert.equal(count(`public.profiles where id in (${ids})`),1);
  assert.equal(count(`private.hmac_model_pending where subject in (${ids})`),1);
 }
});

test('CPF probing is limited and the limit looks like any other refusal',async()=>{
 const owner=await qa.person(),probe=await qa.person(),cpf=syntheticCpf(),fresh=syntheticCpf(),request=randomUUID();
 assert(opened(await register(owner,cpf)));
 for(let i=0;i<5;i++)assert.deepEqual((await register(probe,cpf,request)).body,REFUSED);
 assert.deepEqual((await register(probe,fresh,request)).body,REFUSED);
 assert.equal(count(`private.cpf_refusals where subject='${probe.id}'`),5);
 assert.equal(qa.query("select string_agg(column_name,',' order by column_name) from information_schema.columns where table_name='cpf_refusals'",'supabase_admin'),'id,refused_at,subject');
 qa.query(`update private.cpf_refusals set refused_at=refused_at-interval '25 hours' where subject='${probe.id}'`,'supabase_admin');
 assert(opened(await register(probe,fresh,request)));
});

test('closing or disputing frees the CPF, suspension and verification do not',async()=>{
 const holder=async cpf=>{const p=await qa.person();assert(opened(await register(p,cpf)));return p;};
 const next=async cpf=>register(await qa.person(),cpf);
 for(const [change,frees] of [
  [id=>`insert into account_exit.closed(subject) values('${id}')`,true],
  [id=>`update private.account_identity set identity_state='disputed' where user_id='${id}'`,true],
  [id=>`update private.accounts set state='suspended' where user_id='${id}'`,false],
 ]){
  const cpf=syntheticCpf(),p=await holder(cpf);qa.query(change(p.id),'supabase_admin');
  const reply=await next(cpf);assert.equal(opened(reply),frees);if(!frees)assert.deepEqual(reply.body,REFUSED);
 }
 const cpf=syntheticCpf(),verified=await holder(cpf);
 qa.query(`select private.hmac_model_bind_verified('${verified.id}','${cpf}');delete from private.hmac_model_pending_aliases where request_id=(select request_id from private.hmac_model_pending where subject='${verified.id}')`,'supabase_admin');
 assert.deepEqual((await next(cpf)).body,REFUSED);
});

test('every writer of a claim obeys the rule, and clients cannot reach the helpers',async()=>{
 const owner=await qa.person(),cpf=syntheticCpf();assert(opened(await register(owner,cpf)));
 assert.throws(()=>qa.query(`select private.hmac_model_record_pending('${randomUUID()}','${randomUUID()}','${cpf}')`,'supabase_admin'));
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(qa.query(`select bool_or(has_function_privilege('${role}',p.oid,'execute')) from pg_proc p where proname in ('is_closed','cpf_fingerprint_held','cpf_claim_guard')`,'supabase_admin'),'f');
  assert.equal(qa.query(`select has_table_privilege('${role}','private.cpf_refusals','select')`,'supabase_admin'),'f');
 }
});

test('existing accounts and duplicates survive the migration and its rollback',async()=>{
 const old=await startStack({unique:false});
 try{
  const cpf=syntheticCpf(),requests=[randomUUID(),randomUUID(),randomUUID()],[bare,one,two]=[await old.person(),await old.person(),await old.person()];
  assert(opened(await register(bare,'',requests[0])));
  // The gap being closed: before the migration both accounts open.
  assert(opened(await register(one,cpf,requests[1])));assert(opened(await register(two,cpf,requests[2])));
  const tables=['public.profiles','private.accounts','private.account_identity','private.email_profiles','private.profile_registrations','private.hmac_model_pending','private.hmac_model_pending_aliases'];
  const state=()=>tables.map(t=>old.query(`select md5(coalesce(string_agg(x::text,'|' order by x::text),'')) from ${t} x`,'supabase_admin'));
  const kept=state();
  old.query(source(MIGRATION));assert.deepEqual(state(),kept);
  assert(opened(await bare.rpc('my_profile_registration')));
  assert(opened(await register(bare,'',requests[0])));assert(opened(await register(two,cpf,requests[2])));
  assert.deepEqual((await register(await old.person(),cpf)).body,REFUSED);
  // A new key version must reach both duplicates, or the old key could never retire.
  old.query(`with s as (select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'','') id)
   insert into private.hmac_ops_key_sources(ref,secret_id,scope,purpose,encoding) select '${requests[0]}',id,private.hmac_ops_expected_scope(),'cpf-hmac','hex32' from s;
   select private.hmac_model_stage(2,'${requests[0]}');select private.hmac_model_promote(2)`,'supabase_admin');
  for(const [person,request] of [[one,requests[1]],[two,requests[2]]])assert(opened(await register(person,cpf,request)));
  assert.equal(old.query('select private.hmac_model_covered(2)','supabase_admin'),'t');
  assert.deepEqual((await register(await old.person(),cpf)).body,REFUSED);
  // An account without a CPF can still receive one, but not a CPF in use.
  assert.deepEqual((await register(bare,cpf,requests[0])).body,REFUSED);
  assert(opened(await register(bare,syntheticCpf(),requests[0])));
  const later=state();
  old.query(source('maintenance/app007/rollback.sql'));assert.deepEqual(state(),later);
  assert(opened(await register(await old.person(),cpf)));
  old.query(source(MIGRATION));assert.deepEqual((await register(await old.person(),cpf)).body,REFUSED);
 }finally{await old.stop();}
});

test('the migration stops when the CPF key is unavailable',async()=>{
 const old=await startStack({unique:false});
 try{old.query("update private.hmac_model_policy set write_enabled=false",'supabase_admin');assert.throws(()=>old.query(source(MIGRATION)));assert.equal(count("pg_proc where proname='cpf_claim_guard'",old),0);}finally{await old.stop();}
});
