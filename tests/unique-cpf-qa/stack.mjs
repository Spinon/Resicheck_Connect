// Disposable PostgreSQL, GoTrue and PostgREST on loopback, with the repository
// migrations that the personal signup depends on. No hosted project, synthetic
// people only. Every secret here is random and dies with the run.
import {execFileSync,spawn} from 'node:child_process';
import {createHmac,randomBytes} from 'node:crypto';
import {chownSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createServer as createHttp} from 'node:http';
import {createServer} from 'node:net';
import {tmpdir,userInfo} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {mailbox} from '../password-reset-qa/stack.mjs';

const root=new URL('../../supabase/',import.meta.url);
export const MIGRATION='migrations/20261227150000_connect_unique_cpf.sql';
export const source=name=>readFileSync(new URL(name,root),'utf8').replaceAll('\r\n','\n');
const need=name=>{const v=process.env[name];if(!v)throw Error('Set '+name+'. See README.md.');return v;};
const freePort=()=>new Promise((ok,no)=>{const s=createServer();s.once('error',no).listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>ok(port));});});
function cut(text,from,to){const a=text.indexOf(from),b=text.indexOf(to,a);if(a<0||b<0)throw Error('Migration text changed: '+from);return text.slice(0,a)+text.slice(b);}

// The hosted chain has steps that are not in the repository (identity review,
// company registry and team). Leave out only the parts of APP-007 that patch those objects. The pinned
// hashes in what remains prove that the signup functions match the released ones.
function emailAccount(){
 let sql=source('migrations/20261214035525_connect_email_account.sql');
 for(const name of ['attest_profile_identity','company_correction_resubmit_before_limits','company_registry_job_session','company_registry_manager_intent','finalize_registry_company'])sql=sql.replace(new RegExp(",?\\n  \\('"+name+"','[0-9a-f]{32}'\\)"),'');
 sql=cut(sql,'create function private.identity_badge','revoke all on function private.identity_badge').replace('revoke all on function private.identity_badge',"create function private.identity_badge(subject_id uuid) returns boolean language sql stable as 'select false';\nrevoke all on function private.identity_badge");
 sql=cut(sql,'do $team$','grant connect_hmac_registration to postgres with inherit false,set false;');
 return sql;
}
function closedAccounts(){
 const sql=source('migrations/20261216223304_connect_account_succession_pre_alpha.sql'),a=sql.indexOf('create table account_exit.closed(');
 if(a<0)throw Error('Account exit changed');
 return 'create schema account_exit;'+sql.slice(a,sql.indexOf(');',a)+2)+'alter table account_exit.closed enable row level security;';
}
const bootstrap=`
create role postgres login createrole createdb bypassrls;
create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
create role authenticator login noinherit;grant anon,authenticated,service_role to authenticator;
create role supabase_auth_admin login createrole;
create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path=auth;
grant create on database postgres to supabase_auth_admin;
alter database postgres owner to postgres;grant all on schema public to postgres;
grant usage on schema public to anon,authenticated;
create schema extensions;grant usage on schema extensions to public;create extension pgcrypto with schema extensions;
create schema vault;
create table vault.kept(id uuid primary key default gen_random_uuid(),secret text not null);
create function vault._crypto_aead_det_decrypt(bytea,bytea,bigint,bytea,bytea) returns bytea language sql as 'select $1';
create view vault.decrypted_secrets as select id,secret as decrypted_secret from vault.kept;
create function vault.create_secret(text,text,text) returns uuid language sql security definer as 'insert into vault.kept(secret) values($1) returning id';
grant usage on schema vault to postgres with grant option;
grant select on vault.decrypted_secrets to postgres with grant option;
grant execute on function vault._crypto_aead_det_decrypt(bytea,bytea,bigint,bytea,bytea) to postgres with grant option;`;
const authGrants=`grant usage on schema auth to postgres,anon,authenticated;grant all on all tables in schema auth to postgres;
grant execute on all functions in schema auth to postgres,anon,authenticated;`;

/** `mail` captures the real signup and reset e-mails, with an 8-digit code as in the hosted project. */
export async function startStack({unique=true,mail=false}={}){
 const bin=need('CONNECT_QA_PG_BIN'),gotrue=need('CONNECT_QA_GOTRUE'),postgrest=need('CONNECT_QA_POSTGREST');
 const dir=mkdtempSync(path.join(tmpdir(),'connect-cpf-')),data=path.join(dir,'data'),children=[];
 // PostgreSQL refuses to run as root, common in containers.
 let who={};
 if(userInfo().uid===0){const id=flag=>Number(execFileSync('id',[flag,'postgres'],{encoding:'utf8'}));who={uid:id('-u'),gid:id('-g')};chownSync(dir,who.uid,who.gid);}
 const [pg,auth,rest]=[await freePort(),await freePort(),await freePort()],secret=randomBytes(32).toString('hex');
 const url=user=>'postgres://'+user+'@127.0.0.1:'+pg+'/postgres';
 const psql=(user,args,input)=>execFileSync(path.join(bin,'psql'),[url(user),'-XqAt','-v','ON_ERROR_STOP=1',...args],{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:1<<26}).trim();
 const query=(sql,user='postgres')=>psql(user,['-f','-'],sql);
 const messages=[],smtp=mail&&mailbox(messages),templates=mail&&createHttp((_q,r)=>{r.setHeader('Content-Type','text/html');r.end(source('templates/recovery.html'));});
 const stop=async()=>{for(const c of children)c.kill();if(mail){smtp.close();templates.closeAllConnections();templates.close();}try{execFileSync(path.join(bin,'pg_ctl'),['-D',data,'-m','immediate','-w','stop'],{...who,stdio:'ignore'});}catch{}rmSync(dir,{recursive:true,force:true});};
 try{
  execFileSync(path.join(bin,'initdb'),['-D',data,'-U','supabase_admin','--auth=trust','--encoding=UTF8','--locale=C'],{...who,stdio:'ignore'});
  execFileSync(path.join(bin,'pg_ctl'),['-D',data,'-l',path.join(dir,'log'),'-o',`-h 127.0.0.1 -p ${pg} -k ${dir} -c fsync=off`,'-w','start'],{...who,stdio:'ignore'});
  query(bootstrap,'supabase_admin');
  const authURL='http://127.0.0.1:'+auth;
  const env={PATH:process.env.PATH,HOME:dir,DATABASE_URL:url('supabase_auth_admin'),GOTRUE_DB_DRIVER:'postgres',DB_NAMESPACE:'auth',GOTRUE_API_HOST:'127.0.0.1',PORT:String(auth),
   API_EXTERNAL_URL:authURL,GOTRUE_SITE_URL:authURL,GOTRUE_LOG_LEVEL:'error',GOTRUE_JWT_SECRET:secret,GOTRUE_JWT_EXP:'3600',GOTRUE_JWT_AUD:'authenticated',
   GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',GOTRUE_JWT_ADMIN_ROLES:'service_role',GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'false',GOTRUE_PASSWORD_MIN_LENGTH:'6'};
  if(mail){
   const [smtpPort,filePort]=[await freePort(),await freePort()];smtp.listen(smtpPort,'127.0.0.1');templates.listen(filePort,'127.0.0.1');
   Object.assign(env,{GOTRUE_SMTP_HOST:'127.0.0.1',GOTRUE_SMTP_PORT:String(smtpPort),GOTRUE_SMTP_ADMIN_EMAIL:'connect@example.test',GOTRUE_SMTP_MAX_FREQUENCY:'1s',GOTRUE_RATE_LIMIT_EMAIL_SENT:'1000',
    GOTRUE_MAILER_OTP_EXP:'3600',GOTRUE_MAILER_OTP_LENGTH:'8',GOTRUE_MAILER_TEMPLATES_RECOVERY:'http://127.0.0.1:'+filePort+'/recovery.html'});
  }
  execFileSync(gotrue,['migrate'],{env,cwd:dir,stdio:'ignore'});
  query(authGrants,'supabase_admin');
  for(const name of ['20261106200713_connect_foundation','20261109001359_connect_pending_registration_homolog'])query(source('migrations/'+name+'.sql'));
  query(emailAccount());query(closedAccounts());
  if(unique)query(source(MIGRATION));
  const conf=path.join(dir,'rest.conf');
  writeFileSync(conf,`db-uri="${url('authenticator')}"\ndb-schemas="public"\ndb-anon-role="anon"\njwt-secret="${secret}"\nserver-host="127.0.0.1"\nserver-port=${rest}\nlog-level="crit"\n`);
  const restURL='http://127.0.0.1:'+rest;
  children.push(spawn(gotrue,['serve'],{env,cwd:dir,stdio:'ignore'}),spawn(postgrest,[conf],{stdio:'ignore'}));
  for(const target of [authURL+'/health',restURL+'/'])for(let i=0;;i++){
   try{if((await fetch(target)).status<500)break;}catch{}
   if(i>150)throw Error('Did not start: '+target);await delay(100);
  }
  const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url'),head=b64({alg:'HS256',typ:'JWT'})+'.'+b64({role:'service_role',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600});
  const admin=head+'.'+createHmac('sha256',secret).update(head).digest('base64url');
  const post=async(target,body,bearer)=>{const r=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(bearer??admin)},body:JSON.stringify(body)});const text=await r.text();return{status:r.status,body:text?JSON.parse(text):null};};
  const received=async(email,pattern)=>{for(let i=0;i<100;i++){const found=messages.filter(m=>m.to===email).map(m=>pattern.exec(m.body.replace(/=\n/g,'').replace(/=3D/g,'='))?.[1]).filter(Boolean).at(-1);if(found)return found;await delay(100);}throw Error('No e-mail arrived');};
  return{query,stop,authURL,restURL,
   /** Opens the confirmation link of the newest signup e-mail, as a person would. */
   async confirmSignup(email){const link=new URL((await received(email,/href="([^"]*\/verify\?[^"]*)"/)).replaceAll('&amp;','&'));const r=await fetch(authURL+'/verify'+link.search,{redirect:'manual'});if(r.status!==303||/error/.test(r.headers.get('location')))throw Error('Confirmation link: '+r.status);},
   resetCode:email=>received(email,/<strong>(\d{8})<\/strong>/),
   /** A person with a confirmed e-mail and a real session, without a Connect account yet. */
   async person(){
    const email='pessoa-'+randomBytes(6).toString('hex')+'@example.test',password=randomBytes(12).toString('hex');
    const made=await post(authURL+'/admin/users',{email,password,email_confirm:true});if(made.status!==200)throw Error('Fixture account: '+made.status);
    const session=await post(authURL+'/token?grant_type=password',{email,password});if(session.status!==200)throw Error('Fixture session: '+session.status);
    return{id:made.body.id,email,password,rpc:(name,body={})=>post(restURL+'/rpc/'+name,body,session.body.access_token)};
   }};
 }catch(error){await stop();throw Error((error.stderr?.toString()||error.message).slice(0,2000));}
}
/** Synthetic, valid check digits. Not a lookup of any real person. */
export function syntheticCpf(){
 const digits=Array.from(randomBytes(9),b=>b%10);if(new Set(digits).size===1)return syntheticCpf();
 for(const size of [9,10]){const sum=digits.slice(0,size).reduce((t,d,i)=>t+d*(size+1-i),0)%11;digits.push(sum<2?0:11-sum);}
 return digits.join('');
}
