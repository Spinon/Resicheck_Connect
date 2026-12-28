// Shared emulator driver. The bench APK reaches the disposable servers at
// http://10.0.2.2:56333. Erases the app data: use only on a disposable emulator.
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';

export const app='com.resicheck.connect.pendingonlinephone',slow=Number(process.env.CONNECT_QA_SLOW??1);
const run=promisify(execFile);
// Never block this process: it also carries the app's requests, and a slow adb
// call would make the app give up on a server that is fine.
export const sh=async(...a)=>(await run(process.env.CONNECT_QA_ADB??'adb',['shell',...a],{encoding:'utf8',timeout:120000,maxBuffer:1<<26})).stdout;

/** Sends /auth/v1 and /rest/v1 to the local servers. Anything else answers 503. */
export async function openGate({auth,rest}){
  const requests=[],gate=createServer(async(q,r)=>{
    let body='';for await(const part of q)body+=part;
    const target=q.url.startsWith('/auth/v1/')?auth+q.url.slice(8):rest&&q.url.startsWith('/rest/v1/')?rest+q.url.slice(8):null;
    if(!target){r.writeHead(503,{'content-type':'application/json'});r.end('{}');return;}
    try{
      const {authorization}=q.headers,reply=await fetch(target,{method:q.method,body:body||undefined,headers:{'content-type':'application/json',...(authorization?{authorization}:{})}});
      requests.push(q.method+' '+q.url.split('?')[0]+' '+reply.status);
      r.writeHead(reply.status,{'content-type':reply.headers.get('content-type')??'text/plain'});r.end(Buffer.from(await reply.arrayBuffer()));
    }catch{r.writeHead(503);r.end();}
  });
  await new Promise(done=>gate.listen(56333,'127.0.0.1',done));
  return{requests,close(){gate.closeAllConnections();gate.close();}};
}
export async function nodes(){
  let xml='';try{xml=await sh('uiautomator dump /sdcard/ui.xml >/dev/null && cat /sdcard/ui.xml');}catch{return [];}
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n])=>{const at=k=>new RegExp(' '+k+'="([^"]*)"').exec(n)?.[1]??'';const b=(at('bounds').match(/\d+/g)??[0,0,0,0]).map(Number);
    return{text:at('text'),label:at('content-desc'),type:at('class'),focused:at('focused')==='true',enabled:at('enabled')==='true',x:(b[0]+b[2])>>1,y:(b[1]+b[3])>>1,height:b[3]-b[1]};});
}
export async function until(name,match){
  const end=Date.now()+90000*slow;let seen=[];
  while(Date.now()<end){seen=await nodes();const hit=seen.find(match);if(hit&&hit.height>0)return hit;await delay(500);}
  throw Error('Not on screen: '+name+' | '+seen.map(n=>n.text||n.label).filter(Boolean).join(' / '));
}
export const text=part=>until(part,n=>n.text.includes(part)||n.label.includes(part));
export const tap=n=>sh('input','tap',String(n.x),String(n.y));
export async function press(label){await tap(await until(label,n=>n.label===label&&n.enabled&&!n.type.endsWith('EditText')));}
export const launch=()=>sh('monkey','-p',app,'-c','android.intent.category.LAUNCHER','1');
// Right after a cold start the emulator can drop a tap; repeat it and say so.
export async function openRecovery(){
  for(let attempt=1;attempt<=3;attempt++){
    await press('Esqueci minha senha');
    for(const end=Date.now()+10000*slow;Date.now()<end;await delay(500))if((await nodes()).some(n=>n.label==='Enviar código'))return;
    console.log('tap '+attempt+' on "Esqueci minha senha" did not open the screen');
  }
  throw Error('Recovery screen did not open');
}
export async function type(label,value){
  const box=n=>n.type.endsWith('EditText')&&(n.label===label||n.label.startsWith(label+','));
  await tap(await until(label,box));const now=await until(label+' focused',n=>box(n)&&n.focused);
  if(now.text)for(let i=0;i<now.text.length;i+=20)await sh('input','keyevent','KEYCODE_MOVE_END',...Array(20).fill('KEYCODE_DEL'));
  if(value)await sh('input','text',value.replaceAll(' ','%s'));await delay(500);
  if(/mInputShown=true/.test(await sh('dumpsys','input_method')))await sh('input','keyevent','KEYCODE_BACK');
}
/** What the field shows, to check a mask. */
export const shown=async label=>(await nodes()).find(n=>n.type.endsWith('EditText')&&(n.label===label||n.label.startsWith(label+',')))?.text;
