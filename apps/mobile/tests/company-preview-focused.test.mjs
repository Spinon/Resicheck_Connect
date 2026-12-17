import test from'node:test';import assert from'node:assert/strict';
import{createCompanyPreviewDraft,manualPreviewNotice}from'../src/company-preview-draft.ts';
import{decodeCompanyPreview}from'../../../packages/chat-client/src/company-preview.ts';
import{decodeMinhaReceitaPreview,createMinhaReceitaPreviewSource}from'../../../supabase/workers/company-registry/minha-receita-preview.ts';
import{createCompanyPreviewRuntime}from'../../../supabase/deployment/company-registry-managed-runtime/preview-runtime.ts';
import{createCompanyPreviewCandidate}from'../../../supabase/candidates/company-registry-preview/index.CANDIDATE.ts';
import{createCompanyRegistryFetch}from'../src/company-registry-http.ts';
import{createSessionRpcTransport}from'../../../packages/chat-client/src/session-rpc.ts';
const cnpj='12ABC34501DE35',id=n=>'e2700000-0000-4000-8000-'+String(n).padStart(12,'0'),user=id(1),base='https://ibdlvlwdzmsrbqadrudb.supabase.co',key='sb_publishable_synthetic_preview_only',at=Date.parse('2026-11-18T18:00:00Z');
const schedule=(f,ms)=>{const t=setTimeout(f,ms);return()=>clearTimeout(t);},json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}}),preview=()=>({state:'found',cnpj,suggestions:{name:'Empresa de Teste',address:'RUA Sintética, 1, Município - SP',phone:'0000000000'},registrationStatus:2,datasetMonth:'2026-11',representationVerified:false});
const token=[{alg:'HS256'},{sub:user,session_id:id(2),role:'authenticated',aud:'authenticated',iss:base+'/auth/v1',exp:at/1000+3600},{synthetic:true}].map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.');
const request=(body={p_cnpj:cnpj},bearer=token)=>new Request(base+'/functions/v1/connect-company-registry-preview',{method:'POST',headers:{apikey:key,authorization:'Bearer '+bearer,origin:'https://connect.resicheck.com.br','content-type':'application/json'},body:JSON.stringify(body)});
function runtime(source,adjust={}){let approved=true;const calls=[];const fetch=async(url,init)=>{calls.push({path:new URL(url).pathname,method:init.method,body:init.body});assert.equal(new Headers(init.headers).get('apikey'),key);assert.equal(new Headers(init.headers).get('authorization'),'Bearer '+token);if(url.endsWith('/auth/v1/user'))return json({id:user,role:'authenticated'});if(url.endsWith('/my_profile_registration'))return json({profile_id:user,registration_state:approved?'approved':'rejected',identity_state:'unconfirmed'});if(url.endsWith('/my_connect_memberships'))return json({items:[],has_more:false,next_cursor:null});assert.fail('Unexpected I/O');};const r=createCompanyPreviewRuntime({enabled:true,gatewayJwtRequired:true,publishableKey:key,fetch,now:()=>at,schedule,createId:()=>id(9),source,...adjust});return{r,calls,revoke(){approved=false;}};}

test('disabled preview leaves the manual form editable and does not run the registry check',async()=>{
 const draft=createCompanyPreviewDraft({cnpj,name:'Nome informado',address:'Rua A',phone:''});
 const before=draft.values();assert(draft.begin());
 const r=createCompanyPreviewCandidate();
 try{
  const res=await r.fetch(request());assert.equal(res.status,503);
  assert.deepEqual(await res.json(),{status:'disabled'});
  assert.deepEqual(draft.values(),before);
  draft.edit('name','Razão social correta');assert.equal(draft.values().name,'Razão social correta');
  assert.match(manualPreviewNotice,/cartão do CNPJ/);assert.match(manualPreviewNotice,/Depois de enviar/);
 }finally{r.dispose();}
});
test('draft preserves manual edits, clears only old suggestions and rejects late/cancelled responses',()=>{
 const d=createCompanyPreviewDraft({cnpj,name:'',address:'',phone:''});const first=d.begin();d.edit('phone','meu telefone');assert.deepEqual(d.apply(first,preview()).fields,['name','address']);assert.equal(d.values().phone,'meu telefone');
 d.edit('address','');const second=d.begin();d.apply(second,preview());assert.equal(d.values().address,'');assert.equal(d.values().name,'Empresa de Teste');
 const late=d.begin();d.edit('cnpj','');assert.equal(d.values().name,'');assert.equal(d.values().phone,'meu telefone');d.edit('cnpj',cnpj);assert.equal(d.apply(late,preview()).accepted,false);
 const cancelled=d.begin();d.cancel();assert.equal(d.apply(cancelled,preview()).accepted,false);
 const existing=createCompanyPreviewDraft({cnpj,name:'Nome manual',address:'Rua manual',phone:''});existing.apply(existing.begin(),preview());assert.equal(existing.values().name,'Nome manual');assert.equal(existing.values().address,'Rua manual');
});
test('strict projection uses only available public company fields and never reads QSA/person/email',()=>{
 const raw={cnpj,razao_social:'Empresa de Teste',nome_fantasia:'Marca',situacao_cadastral:2,descricao_tipo_de_logradouro:'RUA',logradouro:'Sintética',numero:'1',municipio:'Município',uf:'SP',ddd_telefone_1:'0000000000'};for(const k of ['qsa','cpf','email'])Object.defineProperty(raw,k,{get(){assert.fail('Sensitive projection read');}});
 assert.deepEqual(decodeMinhaReceitaPreview(raw,cnpj,id(3),at,'2026-11'),preview());const missing=decodeMinhaReceitaPreview({cnpj,razao_social:'Empresa de Teste',situacao_cadastral:2,ddd_telefone_1:'invalid/contact'},cnpj,id(3),at,'2026-11');assert.deepEqual(missing.suggestions,{name:'Empresa de Teste'});
 assert.throws(()=>decodeCompanyPreview({...preview(),representationVerified:true},cnpj));assert.throws(()=>decodeCompanyPreview({...preview(),suggestions:{...preview().suggestions,email:'no'}},cnpj));assert.throws(()=>decodeCompanyPreview({...preview(),cnpj:'wrong'},cnpj));
});
test('actual preview source enforces current/previous month, metadata cache, missing result and OFF',async()=>{
 const calls=[];let month='2026-11',missing=false;const source=createMinhaReceitaPreviewSource({enabled:true,now:()=>at,schedule,fetch:async(url,init)=>{calls.push(url);assert.equal(init.method,'GET');return url.endsWith('/updated')?json({message:month}):missing?json({},404):json({cnpj,razao_social:'Empresa de Teste',situacao_cadastral:2});}});
 assert.equal((await source.lookup(cnpj,id(4))).state,'found');missing=true;assert.deepEqual(await source.lookup(cnpj,id(5)),{state:'not-found',cnpj});assert.equal(calls.filter(x=>x.endsWith('/updated')).length,1);source.dispose();assert.equal((await source.lookup(cnpj,id(5))).state,'unavailable');
 const stale=createMinhaReceitaPreviewSource({enabled:true,now:()=>at,schedule,fetch:async()=>json({message:'2026-09'})});assert.equal((await stale.lookup(cnpj,id(6))).state,'unavailable');stale.dispose();const off=createMinhaReceitaPreviewSource({now:()=>at,schedule,fetch:async()=>assert.fail('OFF source I/O')});assert.equal((await off.lookup(cnpj,id(6))).state,'unavailable');off.dispose();
});
test('actual candidate wires authenticated runtime and bounded source, with only live reads and public GETs',async()=>{
 const calls=[],supplier=[];const candidate=createCompanyPreviewCandidate({enabled:true,gatewayJwtRequired:true,publishableKey:key,now:()=>at,schedule,createId:()=>id(9),fetch:async(url,init)=>{
  calls.push({url,method:init.method});if(url.startsWith('https://minhareceita.org/')){supplier.push(url);assert.equal(init.method,'GET');assert.equal(new Headers(init.headers).get('authorization'),null);return url.endsWith('/updated')?json({message:'2026-11'}):json({cnpj,razao_social:'Empresa de Teste',situacao_cadastral:2,descricao_tipo_de_logradouro:'RUA',logradouro:'Sintética',numero:'1',municipio:'Município',uf:'SP',ddd_telefone_1:'0000000000'});}
  assert.equal(new Headers(init.headers).get('apikey'),key);assert.equal(new Headers(init.headers).get('authorization'),'Bearer '+token);if(url.endsWith('/auth/v1/user'))return json({id:user,role:'authenticated'});if(url.endsWith('/my_profile_registration'))return json({profile_id:user,registration_state:'approved',identity_state:'unconfirmed'});if(url.endsWith('/my_connect_memberships'))return json({items:[]});assert.fail('Unexpected I/O');
 }});const r=await candidate.fetch(request());assert.equal(r.status,200);assert.deepEqual(await r.json(),preview());assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(calls.length,7);assert.equal(supplier.length,2);assert(calls.every(c=>c.method==='GET'||c.url.endsWith('/my_profile_registration')||c.url.endsWith('/my_connect_memberships')));assert.equal((await candidate.fetch(request())).status,429);assert.equal(supplier.length,2);candidate.dispose();
});
test('OFF, malformed/foreign/unauthenticated or unapproved preview never contacts supplier',async()=>{
 assert.equal((await createCompanyPreviewRuntime().fetch(request())).status,503);let lookups=0;const f=runtime({lookup:async()=>{lookups++;return preview();}});assert.equal((await f.r.fetch(request({p_cnpj:cnpj,role:'manager'}))).status,400);assert.equal((await f.r.fetch(request({p_cnpj:cnpj},'invalid'))).status,401);const foreign=request();foreign.headers.set('origin','https://example.invalid');assert.equal((await f.r.fetch(foreign)).status,403);f.revoke();assert.equal((await f.r.fetch(request())).status,403);assert.equal(lookups,0);f.r.dispose();
});
test('revocation or expiry during supplier lookup suppresses response after live recheck',async()=>{
 let f;f=runtime({lookup:async()=>{f.revoke();return preview();}});assert.equal((await f.r.fetch(request())).status,403);f.r.dispose();let now=at;const exp=runtime({lookup:async()=>{now+=3601000;return preview();}},{now:()=>now});assert.equal((await exp.r.fetch(request())).status,403);exp.r.dispose();
});
test('lease transport is opt-in, maps only fixed Edge endpoint, and retires stale-account replies',async()=>{
 let calls=0,delayed,release;const send=async(url,init)=>{calls++;assert.equal(url,base+'/functions/v1/connect-company-registry-preview');assert.equal(init.body,JSON.stringify({p_cnpj:cnpj}));assert.equal(new Headers(init.headers).get('accept-profile'),null);if(delayed)await new Promise(r=>release=r);return json(preview());};
 const existing=async url=>{assert.equal(url,base+'/auth/v1/user');return json({id:user,role:'authenticated'});};const off=createCompanyRegistryFetch(send,key,existing);await assert.rejects(off(base+'/rest/v1/rpc/preview_company_registry_data_v1'));assert.equal(calls,0);
 const mapped=createCompanyRegistryFetch(send,key,existing,{previewEnabled:true}),options={projectUrl:base,publishableKey:key,fetch:mapped,now:()=>at,schedule,timeoutMs:2000};const command={name:'preview_company_registry_data_v1',params:{p_cnpj:cnpj}},signal=new AbortController().signal;
 let t=createSessionRpcTransport(options),bound=await t.bindSession({userId:user,sessionKey:'synthetic',accessToken:token,expiresAt:at+100000});assert(bound.ok);assert((await bound.value.onboarding(command,signal)).error);assert.equal(calls,0);t.signOut();
 t=createSessionRpcTransport({...options,enableCompanyPreview:true});bound=await t.bindSession({userId:user,sessionKey:'synthetic',accessToken:token,expiresAt:at+100000});assert(bound.ok);assert.deepEqual((await bound.value.onboarding(command,signal)).data,preview());delayed=true;const pending=bound.value.onboarding(command,signal);while(!release)await new Promise(r=>setImmediate(r));t.signOut();release();await assert.rejects(pending);assert.equal(calls,2);
});
