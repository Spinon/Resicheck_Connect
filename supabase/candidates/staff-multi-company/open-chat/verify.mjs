import {fixtureDatabase,A,B,actor} from './fixture-db.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
import {startLocalPostgres} from '../../../tests/local-postgres-harness.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const db=await startLocalPostgres('staff-open-chat');
let browser,server;
const {as,setup,readRequest,counters}=fixtureDatabase(db);
try{
 await setup();
 const bundle=await readFile('output/staff-revoke-web/bundle.js'), html=await readFile('output/staff-revoke-web/index.html');
 server=http.createServer((req,res)=>{const js=req.url==='/bundle.js';res.setHeader('Content-Type',js?'text/javascript':'text/html; charset=utf-8');res.end(js?bundle:html);});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage();page.setDefaultTimeout(20000);
 page.on('pageerror',error=>console.error(error.message));
 await page.exposeFunction('fixtureRead',readRequest);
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
 await as(1,`select public.revoke_staff('${A}','${actor(2)}')`);counters.revoked=true;
 await message.waitFor({state:'detached'});
 await page.waitForFunction(async()=>{const s=await window.fixtureState();return !s.host&&!s.context&&!s.heading&&!s.cachedNorth&&s.inbox===0&&s.remaining.length===1&&s.remaining[0]==='Oficina Sul';}).catch(async err=>{throw Error('After revocation: '+JSON.stringify(await state()),{cause:err});});
 const elapsed=Date.now()-start;
 assert.ok(counters.denied>0);
 // Wait past the former first reconnect to ensure Sul stays selectable.
 await new Promise(resolve=>setTimeout(resolve,2200));
 assert.deepEqual((await state()).remaining,['Oficina Sul']);
 assert.equal(counters.southReads,0);
 assert.equal(await page.getByText('Synthetic message 1',{exact:true}).count(),0);
 const closed=await state();assert.ok(!closed.draft);assert.equal(closed.history,0);
 // User selects the other company and enters its staff inbox explicitly.
 await button('Empresas').first().click();await button('Abrir empresa Oficina Sul').click();
 await page.getByRole('button',{name:'Conversas',exact:true}).last().click();await button('Selecionar atendimento de Synthetic person 04').click();
 await message.waitFor();await page.getByText('Synthetic message 4',{exact:true}).first().waitFor();
 assert.equal(await message.inputValue(),'');assert.equal((await state()).context.companyId,B);
 assert.equal(await page.getByText('Synthetic message 1',{exact:true}).count(),0);
 console.log(JSON.stringify({result:'PASS',elapsedMs:elapsed,deniedReads:counters.denied,automaticSouthReads:0,northCacheDropped:true,northDraftCleared:true,southOpenedExplicitly:true}));
}finally{try{await browser?.close();if(server)server.close();}finally{await db.stop();}}
