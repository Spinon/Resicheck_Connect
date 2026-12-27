// The exported Web app against the disposable Auth, database and API, by keyboard
// and touch. Browser proof only: it says nothing about Android.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {startStack,syntheticCpf} from './stack.mjs';

const root=path.resolve(process.argv[2]??''),shots=process.argv[3]&&path.resolve(process.argv[3]);
if(!process.argv[2])throw Error('Usage: web.mjs EXPORTED_WEB_DIR [SCREENSHOT_DIR]');
const {chromium}=createRequire(import.meta.url)(process.env.CONNECT_QA_PLAYWRIGHT??'playwright');
const project='ibdlvlwdzmsrbqadrudb',supabase='https://'+project+'.supabase.co';
const config=JSON.stringify({schemaVersion:1,projectRef:project,projectUrl:supabase,publishableKey:'sb_publishable_'+randomBytes(16).toString('hex')});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'};
const site=createServer(async(q,r)=>{
 const name=new URL(q.url,'http://x').pathname;
 if(name==='/connect-public-config.json'){r.setHeader('Content-Type','application/json');r.end(config);return;}
 try{const file=path.join(root,name==='/'?'index.html':name);if(!file.startsWith(root))throw Error();const data=await readFile(file);r.setHeader('Content-Type',types[path.extname(file)]??'application/octet-stream');r.end(data);}
 catch{r.statusCode=404;r.end();}
});
await new Promise(done=>site.listen(56330,'127.0.0.1',done));
const qa=await startStack(),browser=await chromium.launch(),errors=[],calls=[];let offline=false;
async function open(person){
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2}),page=await context.newPage();
 page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route(supabase+'/**',async route=>{
  const request=route.request(),url=new URL(request.url()),cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const auth=url.pathname.startsWith('/auth/v1/'),target=auth?qa.authURL+url.pathname.slice(8):url.pathname.startsWith('/rest/v1/')?qa.restURL+url.pathname.slice(8):null;
  if(!target||offline&&!auth)return route.fulfill({status:503,headers:cors,json:{}});
  const {authorization}=request.headers(),reply=await fetch(target+url.search,{method:request.method(),body:request.postData()??undefined,headers:{'content-type':'application/json',...(authorization?{authorization}:{})}});
  if(url.pathname.endsWith('/register_profile'))calls.push(JSON.parse(request.postData()).p_cpf);
  return route.fulfill({status:reply.status,headers:{...cors,'content-type':reply.headers.get('content-type')??'text/plain'},body:Buffer.from(await reply.arrayBuffer())});
 });
 const ui={page,press:name=>page.getByRole('button',{name,exact:true}).click(),box:name=>page.getByRole('textbox',{name,exact:true}),
  shot:async name=>{if(shots)await page.screenshot({path:path.join(shots,name+'.png')});}};
 await page.goto('http://127.0.0.1:56330/');
 await ui.box('E-mail').fill(person.email);await ui.box('Senha').fill(person.password);await ui.press('Entrar');
 return ui;
}
const accounts=person=>Number(qa.query(`select count(*) from public.profiles where id='${person.id}'`,'supabase_admin'));
try{
 if(shots)await mkdir(shots,{recursive:true});
 const cpf=syntheticCpf(),mask=cpf.replace(/(...)(...)(...)(..)/,'$1.$2.$3-$4'),[first,second]=[await qa.person(),await qa.person()];
 const a=await open(first);
 await a.box('CPF').waitFor();await a.shot('1-seus-dados');
 await a.box('Nome').fill('Ana Teste');await a.press('Criar minha conta');await a.page.getByTestId('registration-error-cpf').waitFor();
 await a.box('CPF').pressSequentially(cpf.slice(0,10)+(Number(cpf[10])+1)%10);await a.press('Criar minha conta');
 await a.page.getByText('Confira os dígitos verificadores do CPF.').waitFor();await a.shot('2-cpf-invalido');
 assert.equal(calls.length,0);
 await a.box('CPF').fill('');await a.box('CPF').pressSequentially(cpf);assert.equal(await a.box('CPF').inputValue(),mask);
 await a.press('Criar minha conta');await a.box('CPF').waitFor({state:'detached'});
 assert.equal(accounts(first),1);
 await a.page.waitForTimeout(1500);await a.shot('3-conta-criada');

 const b=await open(second);
 await b.box('Nome').fill('Outra Pessoa');await b.box('CPF').fill(mask);await b.press('Criar minha conta');
 await b.page.getByTestId('profile-refused').waitFor();await b.shot('4-cpf-recusado');
 assert.equal(accounts(second),0);
 // A lost answer is a different case: check the progress before sending again.
 offline=true;await b.press('Criar minha conta');await b.page.getByText('Não foi possível carregar seus dados.').waitFor();
 offline=false;await b.press('Atualizar andamento');
 await b.box('CPF').waitFor();
 const other=syntheticCpf();await b.box('Nome').fill('Outra Pessoa');await b.box('CPF').fill(other);await b.press('Criar minha conta');
 await b.box('CPF').waitFor({state:'detached'});assert.equal(accounts(second),1);
 assert.deepEqual(calls,[cpf,cpf,other]);assert.deepEqual(errors,[]);
 for(const {page} of [a,b])assert(!(await page.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}]))).match(new RegExp([cpf,mask,other].join('|').replaceAll('.','\\.'))));
 console.log('Web unique CPF passed');
}catch(error){if(shots)for(const c of browser.contexts())for(const p of c.pages())await p.screenshot({path:path.join(shots,'falha-'+randomBytes(2).toString('hex')+'.png')});throw error;}
finally{await browser.close();await qa.stop();site.closeAllConnections();site.close();}
