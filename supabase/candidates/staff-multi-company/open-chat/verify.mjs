import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
import {startLocalPostgres} from '../../../tests/local-postgres-harness.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const read=async path=>(await readFile(new URL(path,import.meta.url),'utf8')).replaceAll('\r\n','\n');
const A='30000000-0000-4000-8000-000000000001', B='30000000-0000-4000-8000-000000000002';
const actor=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const northChat='40000000-0000-4000-8000-000000000001', southChat='40000000-0000-4000-8000-000000000004';
const db=await startLocalPostgres('staff-open-chat');
let browser,server,revoked=false,southReads=0,denied=0;
async function as(n,sql){
 const claims={role:'authenticated',sub:actor(n),session_id:actor(n).replace(/^1/,'2'),exp:Math.floor(Date.now()/1000)+3600};
 return (await db.sql('actor-'+n,`begin;set local role authenticated;set local request.jwt.claims='${JSON.stringify(claims)}';${sql};commit;`)).output.trim();
}
try{
 await db.sql('auth',await read('../../../tests/postgres-auth-fixture.sql'));
 await db.sql('foundation',await read('../../../migrations/20261106200713_connect_foundation.sql'));
 const migration=await read('../../../migrations/20261109010823_connect_membership_read_homolog.sql');
 function section(start,end){const i=migration.indexOf(start),j=migration.indexOf(end,i+start.length);assert.ok(i>=0&&j>i);return migration.slice(i,j);}
 await db.sql('directory',section('create function private.membership_directory_actor()','do $$begin\n if exists(select 1 from pg_proc')+
   section('create or replace function private.request_staff(','-- Pinned source: supabase/candidates/single-staff-employer/own-employer')+
   section('create function private.connect_own_staff_employer()','-- Pinned source: supabase/candidates/company-search-normalization'));
 const seed=(await read('../../../tests/rls_cases.sql')).split('-- Check privileges/structure')[0];
 await db.sql('setup',seed+await read('../rehearsal.sql')+`
 update public.companies set name='Oficina Norte' where id='${A}';
 update public.companies set name='Oficina Sul' where id='${B}';
 commit;`);
 await as(2,`select public.request_staff('${B}')`);
 await as(6,`select public.approve_staff('${B}','${actor(2)}')`);

 const bundle=await readFile('output/staff-revoke-web/bundle.js'), html=await readFile('output/staff-revoke-web/index.html');
 server=http.createServer((req,res)=>{const js=req.url==='/bundle.js';res.setHeader('Content-Type',js?'text/javascript':'text/html; charset=utf-8');res.end(js?bundle:html);});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage();page.setDefaultTimeout(20000);
 page.on('pageerror',error=>console.error(error.message));
 await page.exposeFunction('fixtureRead',async(path,q,body)=>{
   if(path==='/rest/v1/rpc/my_connect_memberships'){
     assert.deepEqual(body,{p_after_company:null,p_after_role:null});
     return JSON.parse(await as(2,'select public.my_connect_memberships(null,null)'));
   }
   if(path==='/rest/v1/rpc/connect_staff_inbox_recent'){
     const co=body.p_company;assert.ok([A,B].includes(co));assert.equal(body.p_after_id,null);assert.equal(body.p_after_at,null);
     if(co===B)southReads++;
     // The foundation fixture has the scoped inbox RPC. Construct the recent
     // wire projection from its rows and messages visible to that same actor.
     const data=await as(2,`select jsonb_build_object('has_more',false,'next_cursor',null,'items',
       coalesce(jsonb_agg(item || jsonb_build_object('last_message',latest) order by latest->>'accepted_at' desc,item->>'conversation_id' desc),'[]'))
       from jsonb_array_elements(public.connect_staff_inbox('${co}',null)->'items') item
       left join lateral (select jsonb_build_object('id',id,'accepted_at',to_char(accepted_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
       'sequence',sequence,'sender_role',sender_role,'preview',body,'truncated',false) latest from public.messages
       where company_id='${co}' and conversation_id=(item->>'conversation_id')::uuid order by sequence desc limit 1) m on true`);
     return JSON.parse(data);
   }
   const co=q.company_id?.slice(3),cv=(q.id??q.conversation_id)?.slice(3);
   assert.ok(co===A&&cv===northChat||co===B&&cv===southChat);
   assert.equal(q.company_id,'eq.'+co);
   assert.equal(q.id??q.conversation_id,'eq.'+cv);
   if(co===B)southReads++;
   let sql;
   if(path==='/rest/v1/conversations'){
     assert.equal(q.select,'id,company_id,patient_id');
     sql=`select id,company_id,patient_id from public.conversations where company_id='${co}' and id='${cv}'`;
   }else{
     assert.equal(path,'/rest/v1/messages');
     const history='id,company_id,conversation_id,sender_id,sender_role,sequence,accepted_at,kind,body,important';
     assert.ok([history,'id,sequence'].includes(q.select));
     sql=`select ${q.select} from public.messages where company_id='${co}' and conversation_id='${cv}' order by sequence desc limit 26`;
   }
   const rows=JSON.parse(await as(2,`select coalesce(json_agg(t),'[]') from (${sql}) t`));
   if(revoked&&co===A&&path==='/rest/v1/conversations'&&!rows.length)denied++;
   return rows;
 });
 await page.goto('http://127.0.0.1:'+server.address().port);
 const button=name=>page.getByRole('button',{name,exact:true});
 const message=page.getByRole('textbox',{name:'Mensagem',exact:true});
 const state=()=>page.evaluate(()=>window.fixtureState());
 await button('Funcionário · Oficina Norte').click();await button('Atendimentos').click();
 await page.getByText('Synthetic message 1',{exact:true}).waitFor(); // inbox preview, before opening the chat
 await button('Selecionar atendimento de Synthetic person 03').click();
 await message.waitFor();
 await message.fill('Rascunho de Norte');
 await page.waitForFunction(async()=>(await window.fixtureState()).cachedNorth);
 assert.equal((await state()).draft,'Rascunho de Norte');
 const start=Date.now();
 await as(1,`select public.revoke_staff('${A}','${actor(2)}')`);revoked=true;
 await message.waitFor({state:'detached'});
 await page.waitForFunction(async()=>{const s=await window.fixtureState();return !s.host&&!s.context&&!s.heading&&!s.cachedNorth&&s.inbox===0&&s.remaining.length===1&&s.remaining[0]==='Oficina Sul';}).catch(async err=>{throw Error('After revocation: '+JSON.stringify(await state()),{cause:err});});
 const elapsed=Date.now()-start;
 assert.ok(denied>0);
 // Wait past the former first reconnect to ensure Sul stays selectable.
 await new Promise(resolve=>setTimeout(resolve,2200));
 assert.deepEqual((await state()).remaining,['Oficina Sul']);
 assert.equal(southReads,0);
 assert.equal(await page.getByText('Synthetic message 1',{exact:true}).count(),0);
 const closed=await state();assert.ok(!closed.draft);assert.equal(closed.history,0);
 // User selects the other company and enters its staff inbox explicitly.
 await button('Empresas').first().click();await button('Abrir empresa Oficina Sul').click();
 await page.getByRole('button',{name:'Conversas',exact:true}).last().click();await button('Selecionar atendimento de Synthetic person 04').click();
 await message.waitFor();await page.getByText('Synthetic message 4',{exact:true}).first().waitFor();
 assert.equal(await message.inputValue(),'');assert.equal((await state()).context.companyId,B);
 assert.equal(await page.getByText('Synthetic message 1',{exact:true}).count(),0);
 console.log(JSON.stringify({result:'PASS',elapsedMs:elapsed,deniedReads:denied,automaticSouthReads:0,northCacheDropped:true,northDraftCleared:true,southOpenedExplicitly:true}));
}finally{try{await browser?.close();if(server)server.close();}finally{await db.stop();}}
