// Disposable GoTrue + captured e-mail, loopback only. No hosted project, no real
// address, no committed credential: every secret here is random and dies with it.
import {spawn} from 'node:child_process';
import {createHmac,randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {createServer as createHttp} from 'node:http';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

export const AUTH='http://127.0.0.1:56331';
const listen=(server,port)=>new Promise((ok,no)=>server.once('error',no).listen(port,'127.0.0.1',ok));

export function mailbox(messages){
  return createServer(socket=>{
    let data=false,buffer='',body='',to='';
    const say=line=>socket.write(line+'\r\n');
    socket.on('error',()=>{});say('220 qa');
    socket.on('data',chunk=>{
      buffer+=chunk;
      for(let end;(end=buffer.indexOf('\r\n'))>=0;){
        const line=buffer.slice(0,end);buffer=buffer.slice(end+2);
        if(data){if(line==='.'){data=false;messages.push({to,body});body='';say('250 ok');}else body+=line+'\n';continue;}
        const verb=line.slice(0,4).toUpperCase();
        if(verb==='RCPT')to=/<([^>]+)>/.exec(line)?.[1]??'';
        if(verb==='DATA'){data=true;say('354 go');}else if(verb==='QUIT'){say('221 bye');socket.end();}else say('250 ok');
      }
    });
  });
}

export async function startStack({maxFrequency='1s'}={}){
  const binary=process.env.CONNECT_QA_GOTRUE,database=process.env.CONNECT_QA_AUTH_DB;
  if(!binary||!database)throw Error('Set CONNECT_QA_GOTRUE and CONNECT_QA_AUTH_DB. See README.md.');
  if(!['127.0.0.1','localhost'].includes(new URL(database).hostname))throw Error('Loopback database only');
  const messages=[],mail=mailbox(messages),template=await readFile(new URL('../../supabase/templates/recovery.html',import.meta.url));
  const files=createHttp((_q,r)=>{r.setHeader('Content-Type','text/html');r.end(template);});
  await listen(mail,56325);await listen(files,56332);
  const secret=randomBytes(32).toString('hex');
  const env={PATH:process.env.PATH,HOME:'/nonexistent',DATABASE_URL:database,GOTRUE_DB_DRIVER:'postgres',DB_NAMESPACE:'auth',
    GOTRUE_API_HOST:'127.0.0.1',PORT:'56331',API_EXTERNAL_URL:AUTH,GOTRUE_SITE_URL:'http://127.0.0.1:56330',GOTRUE_LOG_LEVEL:'error',
    GOTRUE_JWT_SECRET:secret,GOTRUE_JWT_EXP:'3600',GOTRUE_JWT_AUD:'authenticated',GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',GOTRUE_JWT_ADMIN_ROLES:'service_role',
    GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'false',GOTRUE_PASSWORD_MIN_LENGTH:'6',GOTRUE_SMTP_MAX_FREQUENCY:maxFrequency,
    GOTRUE_SMTP_HOST:'127.0.0.1',GOTRUE_SMTP_PORT:'56325',GOTRUE_SMTP_ADMIN_EMAIL:'connect@example.test',GOTRUE_RATE_LIMIT_EMAIL_SENT:'1000',
    GOTRUE_RATE_LIMIT_VERIFY:'1000',GOTRUE_MAILER_OTP_EXP:'3600',GOTRUE_MAILER_OTP_LENGTH:'6',GOTRUE_MAILER_TEMPLATES_RECOVERY:'http://127.0.0.1:56332/recovery.html',
    GOTRUE_MFA_TOTP_ENROLL_ENABLED:'true',GOTRUE_MFA_TOTP_VERIFY_ENABLED:'true'};
  let log='';const auth=spawn(binary,['serve'],{env,cwd:'/',stdio:['ignore','pipe','pipe']});
  for(const stream of [auth.stdout,auth.stderr])stream.on('data',part=>{log=(log+part).slice(-4000);});
  const stop=async()=>{auth.kill();mail.close();files.closeAllConnections();files.close();};
  for(let i=0;;i++){
    try{if((await fetch(AUTH+'/health')).ok)break;}catch{}
    if(i>100||auth.exitCode!==null){await stop();throw Error('Auth did not start: '+log);}
    await delay(100);
  }
  const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url'),head=b64({alg:'HS256',typ:'JWT'})+'.'+b64({role:'service_role',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600});
  const admin=head+'.'+createHmac('sha256',secret).update(head).digest('base64url');
  const call=async(path,body,bearer,method='POST')=>{const r=await fetch(AUTH+path,{method,headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},body:body&&JSON.stringify(body)});const text=await r.text();return{status:r.status,body:text?JSON.parse(text):null};};
  return{messages,call,stop,
    async account(){const email='pessoa-'+randomBytes(6).toString('hex')+'@example.test',password=randomBytes(12).toString('hex');
      const made=await call('/admin/users',{email,password,email_confirm:true},admin);if(made.status!==200)throw Error('Fixture account: '+made.status);return{email,password};},
    async code(email,after=0){for(let i=0;i<50;i++){const found=messages.slice(after).filter(m=>m.to===email).at(-1);if(found)return /<strong>(\d{6,10})<\/strong>/.exec(found.body.replace(/=\n/g,''))?.[1];await delay(50);}return null;}};
}
