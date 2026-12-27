// Drives a QA APK in an emulator against the disposable Auth. The APK must be
// built only for this bench: its fetch points to http://10.0.2.2:56333.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {AUTH,startStack} from './stack.mjs';

const adbPath=process.env.CONNECT_QA_ADB??'adb',app='com.resicheck.connect.pendingonlinephone';
const adb=(...a)=>execFileSync(adbPath,a,{encoding:'utf8',timeout:120000,maxBuffer:1<<26,stdio:['ignore','pipe','pipe']});
const sh=(...a)=>adb('shell',...a),slow=Number(process.env.CONNECT_QA_SLOW??1);
const requests=[];
const gate=createServer(async(q,r)=>{
  let body='';for await(const part of q)body+=part;
  if(!q.url.startsWith('/auth/v1/')){r.writeHead(503,{'content-type':'application/json'});r.end('{}');return;}
  const reply=await fetch(AUTH+q.url.slice(8),{method:q.method,body:body||undefined,headers:{'content-type':'application/json',...(q.headers.authorization?{authorization:q.headers.authorization}:{})}});
  requests.push(q.method+' '+q.url+' '+reply.status);
  r.writeHead(reply.status,{'content-type':reply.headers.get('content-type')??'text/plain'});r.end(Buffer.from(await reply.arrayBuffer()));
});
await new Promise(done=>gate.listen(56333,'127.0.0.1',done));
const qa=await startStack();
function nodes(){
  let xml='';try{sh('uiautomator','dump','/sdcard/ui.xml');xml=sh('cat','/sdcard/ui.xml');}catch{return [];}
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n])=>{const at=k=>new RegExp(' '+k+'="([^"]*)"').exec(n)?.[1]??'';const b=(at('bounds').match(/\d+/g)??[0,0,0,0]).map(Number);
    return{text:at('text'),label:at('content-desc'),type:at('class'),focused:at('focused')==='true',x:(b[0]+b[2])>>1,y:(b[1]+b[3])>>1,height:b[3]-b[1]};});
}
async function until(name,match){
  const end=Date.now()+90000*slow;let seen=[];
  while(Date.now()<end){seen=nodes();const hit=seen.find(match);if(hit&&hit.height>0)return hit;await delay(500);}
  throw Error('Not on screen: '+name+' | '+seen.map(n=>n.text||n.label).filter(Boolean).join(' / '));
}
const text=part=>until(part,n=>n.text.includes(part)||n.label.includes(part));
const tap=n=>sh('input','tap',String(n.x),String(n.y));
async function press(label){tap(await until(label,n=>n.label===label&&!n.type.endsWith('EditText')));}
// Right after a cold start the emulator can drop a tap; repeat it and say so.
async function openRecovery(){
  for(let attempt=1;attempt<=3;attempt++){
    await press('Esqueci minha senha');
    for(const end=Date.now()+10000*slow;Date.now()<end;await delay(500))if(nodes().some(n=>n.label==='Enviar código'))return;
    console.log('tap '+attempt+' on "Esqueci minha senha" did not open the screen');
  }
  throw Error('Recovery screen did not open');
}
async function type(label,value){
  const box=n=>n.type.endsWith('EditText')&&(n.label===label||n.label.startsWith(label+','));
  tap(await until(label,box));const now=await until(label+' focused',n=>box(n)&&n.focused);
  if(now.text)for(let i=0;i<now.text.length;i+=20)sh('input','keyevent','KEYCODE_MOVE_END',...Array(20).fill('KEYCODE_DEL'));
  sh('input','text',value);await delay(500);
  if(/mInputShown=true/.test(sh('dumpsys','input_method')))sh('input','keyevent','KEYCODE_BACK');
}
try{
  const person=await qa.account(),password='Nova'+randomBytes(8).toString('hex');
  sh('pm','clear',app);sh('monkey','-p',app,'-c','android.intent.category.LAUNCHER','1');
  await openRecovery();await type('E-mail',person.email);await press('Enviar código');
  await text('Se houver uma conta com este e-mail');console.log('ok receipt');
  const code=await qa.code(person.email);
  sh('input','keyevent','KEYCODE_HOME');await delay(5000);sh('monkey','-p',app,'-c','android.intent.category.LAUNCHER','1');
  await text('Se houver uma conta com este e-mail');console.log('ok left for the e-mail and came back');
  await type('Código recebido por e-mail',code==='000000'?'000001':'000000');await type('Nova senha',password);await press('Salvar nova senha');
  await text('Código incorreto ou vencido');console.log('ok wrong code');
  sh('am','force-stop',app);sh('monkey','-p',app,'-c','android.intent.category.LAUNCHER','1');
  await openRecovery();await type('E-mail',person.email);await press('Já tenho um código');
  await type('Código recebido por e-mail',code);await type('Nova senha','abc');await press('Salvar nova senha');
  await text('Código confirmado.');console.log('ok restart, then code accepted and weak password refused');
  await type('Nova senha',password);await press('Salvar nova senha');
  await text('Senha alterada.');await press('Ir para entrar');console.log('ok changed');
  await type('E-mail',person.email);await type('Senha',person.password);await press('Entrar');
  await text('E-mail ou senha inválidos.');console.log('ok old password refused');
  await type('E-mail',person.email);await type('Senha',password);await press('Entrar');
  await text('Andamento do cadastro');console.log('ok signed in with the new password');
  assert(requests.includes('PUT /auth/v1/user 200'));
  console.log('Android password reset passed');
}finally{console.log(requests.join('\n'));await qa.stop();gate.closeAllConnections();gate.close();}
