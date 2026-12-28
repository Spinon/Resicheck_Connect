// The exported Web app, by touch and keyboard, against the disposable Auth.
// Browser proof only: it says nothing about Android.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {AUTH,startStack} from './stack.mjs';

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
const qa=await startStack(),browser=await chromium.launch();
try{
  if(shots)await mkdir(shots,{recursive:true});
  const person=await qa.account(),password='Nova-'+randomBytes(8).toString('hex');
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(supabase+'/**',async route=>{
    const request=route.request(),url=new URL(request.url()),cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    // No business data in this bench: only Auth is real.
    if(!url.pathname.startsWith('/auth/v1/'))return route.fulfill({status:503,headers:cors,json:{}});
    const headers=request.headers(),reply=await fetch(AUTH+url.pathname.slice(8)+url.search,{method:request.method(),body:request.postData()??undefined,
      headers:{'content-type':'application/json',...(headers.authorization?{authorization:headers.authorization}:{})}});
    requests.push(request.method()+' '+url.pathname+' '+reply.status);
    return route.fulfill({status:reply.status,headers:{...cors,'content-type':reply.headers.get('content-type')??'text/plain'},body:Buffer.from(await reply.arrayBuffer())});
  });
  const press=name=>page.getByRole('button',{name,exact:true}).click(),shot=async name=>{if(shots)await page.screenshot({path:path.join(shots,name+'.png')});};
  await page.goto('http://127.0.0.1:56330/');
  await page.getByRole('button',{name:'Esqueci minha senha'}).waitFor();await shot('1-entrar');
  await press('Esqueci minha senha');
  await press('Enviar código');await page.getByText('Informe um e-mail válido.').waitFor();
  await page.getByRole('textbox',{name:'E-mail',exact:true}).fill(person.email);await shot('2-pedir-codigo');
  await press('Enviar código');
  await page.getByTestId('password-reset-notice').waitFor();await shot('3-codigo-e-senha');
  const code=await qa.code(person.email);
  // Reading the e-mail elsewhere covers this page and unmounts the form.
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await page.getByText('Sua conversa está protegida').waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const resume=page.getByRole('button',{name:'Continuar',exact:true});if(await resume.isVisible())await resume.click();
  await page.getByTestId('password-reset-notice').waitFor();
  await page.getByRole('textbox',{name:'Código recebido por e-mail',exact:true}).fill(code==='000000'?'000001':'000000');
  await page.getByRole('textbox',{name:'Nova senha',exact:true}).fill(password);await press('Salvar nova senha');
  await page.getByText('Código incorreto ou vencido').waitFor();
  await page.getByRole('textbox',{name:'Código recebido por e-mail',exact:true}).fill(code);
  await page.getByRole('textbox',{name:'Nova senha',exact:true}).fill('abc');await press('Salvar nova senha');
  await page.getByText('Código confirmado.').waitFor();await page.getByText('Escolha uma senha mais forte.').waitFor();
  await page.getByRole('textbox',{name:'Nova senha',exact:true}).fill(password);await press('Salvar nova senha');
  await page.getByTestId('password-changed').waitFor();await shot('4-senha-alterada');
  await press('Ir para entrar');
  const enter=async secret=>{await page.getByRole('textbox',{name:'E-mail',exact:true}).fill(person.email);await page.getByRole('textbox',{name:'Senha',exact:true}).fill(secret);await press('Entrar');};
  await enter(person.password);await page.getByText('Não foi possível entrar.').waitFor();
  await enter(password);await page.getByText('Bom ter você aqui').waitFor({state:'detached'});
  assert(requests.includes('PUT /auth/v1/user 200'));assert(requests.includes('POST /auth/v1/token 200'));
  assert.deepEqual(errors,[]);
  const stored=await page.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}]));
  assert(!stored.includes(password)&&!stored.includes(code)&&!stored.includes(person.email));
  console.log('Web password reset passed');
}finally{await browser.close();await qa.stop();site.closeAllConnections();site.close();}
