import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {startLocalPostgres} from '../../../tests/local-postgres-harness.mjs';
import {fixtureDatabase,A,B,actor} from '../open-chat/fixture-db.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const source=await readFile(process.argv[2]);
assert.equal(createHash('sha256').update(source).digest('hex'),'4a725adcf8fd4df215512fc9014ec0dad2f10ab740569ff62d807f9cb2b89bd8');
const origin='https://connect.resicheck.com.br';
const html=await readFile('output/staff-invite-web/index.html'), bundle=await readFile('output/staff-invite-web/bundle.js');
const browser=await chromium.launch({channel:'msedge',headless:true});
async function journey(plural,pluralDatabase=plural){
 const db=await startLocalPostgres('normal-staff-invite'), contexts=[];
 const {setup,as}=fixtureDatabase(db);
 const mode=plural?'multi':pluralDatabase?'client-off-db-multi':'single';
 let link,acceptCalls=0,attendanceReads=0,stage='install';
 try{
  await setup({plural:pluralDatabase,approveSouth:false});
  await db.sql('link-owner',`create role membership_link_runtime nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication;
   grant usage,create on schema private to membership_link_runtime;grant usage on schema auth to membership_link_runtime;
   grant execute on function auth.uid(),auth.jwt(),private.lock_accounts(uuid[]),private.has_role(uuid,text) to membership_link_runtime;`);
  await db.sql('source',source.toString());
  const signatures=['issue_membership_secret_link_v1(uuid,uuid,text,text,integer)','accept_membership_secret_link_v1(uuid,text,uuid,text)'];
  await db.sql('enable-staff',`revoke create on schema private from membership_link_runtime;
   update private.membership_link_policy_v1 set enabled=true where kind='staff';
   ${signatures.map(s=>'grant execute on function public.'+s+',private.'+s+' to authenticated;').join('\n')}`);
  const records=async()=>JSON.parse((await db.sql('counts',`select jsonb_build_array(
   (select count(*) from public.memberships where user_id='${actor(2)}' and role='staff' and state='active' and company_id='${A}'),
   (select count(*) from public.memberships where user_id='${actor(2)}' and role='staff' and company_id='${B}'),
   (select count(*) from private.membership_link_events_v1 where company_id='${B}' and actor_id='${actor(2)}' and action='accepted'),
   (select count(*) from private.audit_events where actor_id='${actor(2)}' and company_id='${B}' and action='staff-invite-accepted'))`)).output.trim());
  async function open(n){
   const ctx=await browser.newContext({serviceWorkers:'block'});contexts.push(ctx);
   // Fulfil the app origin inside this browser context. No DNS, hosted requests or sharing.
   await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/bundle.js')return route.fulfill({contentType:'application/javascript',body:bundle});
    if(url.pathname==='/'||url.pathname.startsWith('/v1/membership-invites/'))return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    return route.abort();
   });
   const p=await ctx.newPage();p.setDefaultTimeout(8000);
   await p.exposeFunction('fixtureConfig',()=>({manager:n===6,plural,user:actor(n)}));
   await p.exposeFunction('holdFixtureLink',value=>{assert.equal(n,6);link=value;});
   await p.exposeFunction('fixtureRead',async(path,query,body)=>{
    if(path.includes('staff_inbox')||path.endsWith('/conversations')||path.endsWith('/messages'))attendanceReads++;
    if(path.endsWith('/my_connect_memberships'))return JSON.parse(await as(n,'select public.my_connect_memberships(null,null)'));
    if(path.endsWith('/my_connect_staff_employer'))return JSON.parse(await as(n,'select public.my_connect_staff_employer()'));
    if(path==='/rest/v1/companies'){
     assert.equal(query.id,'eq.'+B);
     return JSON.parse(await as(n,`select json_agg(t) from (select id,name,address,phone from public.companies where id='${B}') t`));
    }
    // Only the two expected product RPCs can receive the opaque one-use value.
    const issuing=path==='/rest/v1/rpc/issue_membership_secret_link_v1';
    assert.ok(issuing || path==='/rest/v1/rpc/accept_membership_secret_link_v1');
    assert.equal(n,issuing?6:2);assert.equal(body.p_kind,'staff');
    assert.equal(issuing?body.p_company:body.p_expected_company,B);
    const id=issuing?body.p_request:body.p_invite;
    assert.ok(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)&&/^[0-9a-f]{64}$/.test(body.p_token));
    if(issuing)assert.equal(body.p_ttl_seconds,604800);else acceptCalls++;
    const call=issuing?`public.issue_membership_secret_link_v1('${id}','${B}','staff','${body.p_token}',604800)`:
       `public.accept_membership_secret_link_v1('${id}','${body.p_token}','${B}','staff')`;
    // Catch the normal business rejection inside the fixture so SQL error logs never echo arguments.
    const sql=`set local time zone 'UTC'; create function pg_temp.checked() returns jsonb language plpgsql security invoker as
      $$begin return ${call}; exception when sqlstate 'P0001' then return jsonb_build_object('fixtureRefused',true);end$$;
      select pg_temp.checked()`;
    return JSON.parse(await as(n,sql));
   });
   await p.goto(origin);return p;
  }
  const button=(p,name)=>p.getByRole('button',{name,exact:true}).first();
  stage='manager-company';const manager=await open(6);
  await button(manager,'Empresas').click();await button(manager,'Abrir empresa Oficina Sul').click();
  stage='manager-issue';await button(manager,'Convidar funcionário').click();await button(manager,'Criar link secreto').click();
  await button(manager,'Compartilhar link').click();
  assert.ok(typeof link==='string' && link.startsWith(origin+'/v1/membership-invites/staff/'));
  stage='initial-directory';const staff=await open(2);
  const directory=(p,names)=>p.waitForFunction(expected=>JSON.stringify(window.fixtureState?.().names)===JSON.stringify(expected),names);
  await directory(staff,['Oficina Norte']);assert.deepEqual(await records(),[1,0,0,0]);
  async function review(){
   // Navigate from the isolated page to the actual generated link. Do not pass it to Playwright navigation logs.
   await staff.evaluate(value=>{location.assign(value);},link);
   if(plural){
    await button(staff,'Aceitar como funcionário').waitFor();
    assert.ok(await staff.getByText('Oficina Sul',{exact:true}).count()>0);
   }else{
    await staff.getByText('Você já atende por outra empresa. Nesta versão, só é possível ter um vínculo ativo de funcionário.',{exact:true}).waitFor();
   }
   assert.equal(await staff.evaluate(()=>location.hash.length),0);
  }
  stage='review';await review();assert.deepEqual(await records(),[1,0,0,0]);
  stage='accept';
  if(plural){
   await button(staff,'Aceitar como funcionário').click();
   for(let round=1;round<=2;round++){
    if(round===2){stage='repeat';await review();await button(staff,'Aceitar como funcionário').click();}
    await button(staff,'Ver minhas empresas').click();await directory(staff,['Oficina Norte','Oficina Sul']);
    const state=await staff.evaluate(()=>window.fixtureState());
    assert.equal(state.context,null);assert.equal(state.inbox,null);assert.notEqual(state.company,B);
    assert.ok(!['chat','inbox','team','company'].includes(state.route));
    const companyChoices=staff.getByRole('button',{name:/^(Abrir empresa|Funcionário ·) Oficina Sul$/});
    if(!await companyChoices.count())await button(staff,'Empresas').click();
    await companyChoices.first().waitFor();
    await staff.getByRole('button',{name:/^(Abrir empresa|Funcionário ·) Oficina Norte$/}).first().waitFor();
    assert.equal(attendanceReads,0);
    assert.deepEqual(await records(),[1,1,1,1]);assert.equal(acceptCalls,round);
   }
  }else{
   assert.equal(await button(staff,'Aceitar como funcionário').count(),0);
   assert.equal(acceptCalls,0);assert.deepEqual(await records(),[1,0,0,0]);
   await staff.goto(origin);await directory(staff,['Oficina Norte']);
  }
  console.log(JSON.stringify({mode,acceptCalls,[plural?'northAndSouthActive':'northOnly']:true,attendanceReads,counts:await records()}));
 }catch(error){console.error('Failed phase',mode,stage);throw new Error(String(error.message).replace(/[0-9a-f]{64}/gi,'[private]'));}
 finally{link=undefined;try{for(const ctx of contexts)await ctx.close();}finally{await db.stop();}}
}
try{if(process.argv.includes('--mixed-only'))await journey(false,true);else{await journey(true);await journey(false);await journey(false,true);}}finally{await browser.close();}
