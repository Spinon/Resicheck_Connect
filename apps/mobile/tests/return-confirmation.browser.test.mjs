import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import ts from 'typescript';

const browser=process.env.CONNECT_QA_CHROMIUM;
assert.ok(browser,'Set CONNECT_QA_CHROMIUM to the local Chromium executable');
const modules=new Map();
for(const [route,file] of [['/life.js','../src/web/browser-lifecycle.ts'],['/setting.js','../src/return-confirmation.ts']]){
  const source=await readFile(new URL(file,import.meta.url),'utf8');
  modules.set(route,ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}));
}
const html=`<button id="resume" hidden>Continuar</button><input id="pref" type="checkbox">
<script type="module">
import {bindBrowserLifecycle} from '/life.js';
import {confirmationEnabled,requireConfirmation,saveConfirmation} from '/setting.js';
const store={read:k=>localStorage.getItem(k),write:(k,v)=>localStorage.setItem(k,v)};
const user='00000000-0000-4000-8000-000000000279';
const button=document.querySelector('#resume'), toggle=document.querySelector('#pref');
toggle.checked=confirmationEnabled(store,user);
toggle.onchange=()=>saveConfirmation(store,user,toggle.checked);
const lifecycle=bindBrowserLifecycle({document,window,requireConfirmation:()=>requireConfirmation(store,user),cover:c=>button.hidden=!c,
 app:{suspend(){window.suspended++},resume(){window.resumed++},dispose(){window.disposed=true}}});
window.suspended=0;window.resumed=0;button.onclick=()=>lifecycle.resume();window.ready=true;
</script>`;
const server=createServer((req,res)=>{const js=modules.get(req.url);res.setHeader('Content-Type',js?'text/javascript':'text/html');res.end(js??html);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/';
const profile=await mkdtemp(join(tmpdir(),'connect-return-qa-'));
const chrome=spawn(browser,['--headless=new','--disable-extensions','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
const sockets=[];
async function until(fn){for(let i=0;i<150;i++){const r=await fn();if(r)return r;await delay(50);}throw Error('Timed out checking browser state');}
try{
 const port=await until(()=>readFile(join(profile,'DevToolsActivePort'),'utf8').then(s=>s.split('\n')[0]).catch(()=>null));
 const dev='http://127.0.0.1:'+port;
 async function page(target){
   const {webSocketDebuggerUrl}=await (await fetch(dev+'/json/new?'+encodeURIComponent(target),{method:'PUT'})).json();
   const ws=new WebSocket(webSocketDebuggerUrl);sockets.push(ws);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
   let seq=0;const pending=new Map();ws.onmessage=e=>{const v=JSON.parse(e.data);if(pending.has(v.id)){pending.get(v.id)(v);pending.delete(v.id);}};
   async function send(method,params={}){const id=++seq;const reply=new Promise(r=>pending.set(id,r));ws.send(JSON.stringify({id,method,params}));const v=await reply;assert.ok(!v.error);return v.result;}
   async function expr(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true});assert.ok(!r.exceptionDetails);return r.result.value;}
   return {send,expr};
 }
 const other=await page('about:blank'), app=await page(url);
 const visible='document.querySelector("#resume").hidden';
 await until(()=>app.expr('window.ready'));
 async function back(){await other.send('Page.bringToFront');await until(()=>app.expr("document.visibilityState==='hidden'"));await app.send('Page.bringToFront');await until(()=>app.expr("document.hasFocus()"));}
 assert.equal(await app.expr('pref.checked'),false);
 await back();assert.equal(await app.expr(visible),true);assert.equal(await app.expr('window.resumed'),1);
 await app.expr('pref.click()');await back();assert.equal(await app.expr(visible),false);
 await app.expr('resume.click()');assert.equal(await app.expr(visible),true);
 await app.send('Page.reload');await until(()=>app.expr('window.ready && pref.checked'));
 await back();assert.equal(await app.expr(visible),false);
 await app.expr('resume.click();pref.click()');await back();assert.equal(await app.expr(visible),true);
 const reopened=await page(url);await until(()=>reopened.expr('window.ready'));assert.equal(await reopened.expr('pref.checked'),false);
 console.log('Chromium: real focus/visibility events; default OFF, ON requires Continue, explicit OFF survived reopening.');
}finally{for(const ws of sockets)ws.close();chrome.kill();server.close();}
