import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHmac,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {prepare} from './prepare.mjs';
import {catalog} from './catalog.mjs';
import {seed} from './seed.mjs';
const label='connect-media-041-'+randomBytes(8).toString('hex');
const tag={db:'postgres:17.6.1.143',auth:'gotrue:v2.193.0',rest:'postgrest:v14.14',storage:'storage-api:v1.65.1',edge:'edge-runtime:v1.74.2'};
const secret=randomBytes(36).toString('hex'), password=randomBytes(32).toString('hex');
const tenant='connect-media-revocation-qa';
function jwt(role){
  const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const data=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role,ref:tenant,iss:'qa',exp:Math.floor(Date.now()/1000)+1800});
  return data+'.'+createHmac('sha256',secret).update(data).digest('base64url');
}
const anon=jwt('anon'), service=jwt('service_role');
const env={...process.env};
function docker(args,input, extra={}){
  const r=spawnSync('docker',['--context','desktop-linux',...args],{input,encoding:'utf8',env:{...env,...extra},timeout:45000,windowsHide:true});
  return {ok:r.status===0,out:r.stdout?.trim()??'',err:r.stderr??''};
}
function must(r,stage){
  if(!r.ok){
    const lines=(r.out+'\n'+r.err).split(/\r?\n/).filter(l=>/^(HTTP |AssertionError|Error:|ERROR:|DETAIL:|LINE [0-9]+:|docker:|[0-9]+ !== [0-9]+)/.test(l));
    const safe=lines.filter(l=>!/(bearer|password|secret|token|eyJ|DETAIL:|LINE [0-9]+:)/i.test(l)).map(l=>l.slice(0,230));
    throw Error(stage+' '+safe.join(' '));
  }
  return r.out;
}
for(const t of Object.values(tag))must(docker(['image','inspect','public.ecr.aws/supabase/'+t,'--format','{{.Id}}']),'cached image '+t);
const dir=await prepare();
const ids={};
function start(kind,vars,opts,args=[]){
  const run=['run','-d','--pull','never','--name',label+'-'+kind,'--label','connect.qa.run='+label,'--restart=no',
    '--log-driver','none','--security-opt','no-new-privileges','--network',kind==='db'?'none':'container:'+ids.db,
    '--pids-limit','256','--memory',kind==='db'?'900m':'384m',...(kind==='db'?[]:['--cap-drop','ALL','--read-only']),
    ...Object.keys(vars).flatMap(k=>['-e',k]),...opts,'public.ecr.aws/supabase/'+tag[kind],...args];
  ids[kind]=must(docker(run,undefined,vars),'start '+kind);
  assert.match(ids[kind],/^[a-f0-9]{64}$/);
}
async function ready(kind,args){
  const until=Date.now()+80000;
  do{
    if(docker(['exec',ids[kind],...args]).ok)return;
    if(docker(['inspect','--format','{{.State.Running}}',ids[kind]]).out!=='true')throw Error(kind+' exited before readiness');
    await sleep(500);
  }while(Date.now()<until);
  throw Error(kind+' readiness timeout');
}
function sql(body){return must(docker(['exec','-i',ids.db,'psql','-XqAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'],body),'SQL');}
const uri=role=>'postgres://'+role+':'+password+'@127.0.0.1:5432/postgres';
const mount=['--mount','type=bind,src='+dir+',dst=/qa,readonly'];
const tmp=['--tmpfs','/tmp:rw,nosuid,nodev,size=64m,mode=1777'];
try{
  for(const name of ['journey.mjs','photo.mjs'])await fs.copyFile(new URL(name,import.meta.url),path.join(dir,name));
  await fs.copyFile(new URL('./main.ts.template',import.meta.url),path.join(dir,'index.ts'));
  await fs.copyFile(new URL('../../apps/mobile/src/active-experience.ts',import.meta.url),path.join(dir,'active-experience.ts'));
  start('db',{POSTGRES_PASSWORD:password,POSTGRES_DB:'postgres',JWT_SECRET:secret,JWT_EXP:'1800'},
    ['--tmpfs','/var/lib/postgresql/data:rw,nosuid,nodev,size=768m','--tmpfs','/var/run/postgresql:rw,nosuid,nodev,size=8m,mode=1777'],
    ['postgres','-c','config_file=/etc/postgresql/postgresql.conf','-c','shared_buffers=64MB','-c','log_statement=none']);
  await ready('db',['pg_isready','-h','127.0.0.1','-U','postgres']);
  assert.equal(docker(['inspect','--format','{{.HostConfig.NetworkMode}}',ids.db]).out,'none');
  sql(['authenticator','supabase_auth_admin','supabase_storage_admin'].map(r=>"alter role "+r+" password '"+password+"';").join('\n'));
  start('auth',{GOTRUE_API_HOST:'127.0.0.1',GOTRUE_API_PORT:'9999',API_EXTERNAL_URL:'http://127.0.0.1/auth/v1',
    GOTRUE_SITE_URL:'http://127.0.0.1',GOTRUE_DB_DRIVER:'postgres',GOTRUE_DB_DATABASE_URL:uri('supabase_auth_admin'),
    GOTRUE_JWT_SECRET:secret,GOTRUE_JWT_ISSUER:'http://127.0.0.1/auth/v1',GOTRUE_JWT_AUD:'authenticated',
    GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'true',
    GOTRUE_DISABLE_SIGNUP:'false',GOTRUE_RATE_LIMIT_EMAIL_SENT:'30',GOTRUE_LOG_LEVEL:'error'},tmp);
  await ready('auth',['wget','-q','--spider','http://127.0.0.1:9999/health']);
  start('rest',{PGRST_DB_URI:uri('authenticator'),PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:secret,
    PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:'3000',PGRST_ADMIN_SERVER_HOST:'127.0.0.1',PGRST_ADMIN_SERVER_PORT:'3001',PGRST_LOG_LEVEL:'crit'},[]);
  await ready('rest',['postgrest','--ready']);
  start('storage',{HOST:'127.0.0.1',PORT:'5000',ANON_KEY:anon,SERVICE_KEY:service,
    POSTGREST_URL:'http://127.0.0.1:3000',AUTH_JWT_SECRET:secret,DATABASE_URL:uri('supabase_storage_admin'),
    STORAGE_BACKEND:'file',GLOBAL_S3_BUCKET:tenant,FILE_STORAGE_BACKEND_PATH:'/var/lib/storage',TENANT_ID:tenant,
    REGION:'us-east-1',S3_PROTOCOL_ENABLED:'true',S3_PROTOCOL_ENFORCE_REGION:'true',S3_PROTOCOL_PREFIX:'/storage/v1',
    ENABLE_IMAGE_TRANSFORMATION:'false',LOG_LEVEL:'error'},[...tmp,'--tmpfs','/var/lib/storage:rw,nosuid,nodev,size=32m,mode=1777']);
  await ready('storage',['wget','-q','--spider','http://127.0.0.1:5000/status']);
  start('edge',{DENO_DIR:'/tmp/deno',SUPABASE_URL:'http://127.0.0.1',SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_publishable_local_qa"}',QA_PUBLIC_ANON:anon},
    [...tmp,...mount],['start','--ip','127.0.0.1','--port','9000','--main-service','/qa']);
  const loginPassword=randomBytes(26).toString('hex');
  // Reuse the cached Node binary in an independent container, with no
  // database password, service key, storage volume or administrative session.
  const runClient=phase=>must(docker(['run','--rm','--pull','never','--read-only','--cap-drop','ALL',
    '--security-opt','no-new-privileges','--log-driver','none','--label','connect.qa.run='+label,
    '--network','container:'+ids.db,...mount,'-e','QA_PASSWORD','--entrypoint','node',
    'public.ecr.aws/supabase/'+tag.storage,'/qa/journey.mjs',phase],undefined,{QA_PASSWORD:loginPassword}),phase);
  runClient('accounts');
  sql(catalog());sql(seed());
  console.log(runClient('read'));
  assert.equal(sql("select count(*) from private.audit_events where action='staff-revoked'"),'1');
  console.log('revocationAuditRows=1');
}finally{
  const owned=must(docker(['ps','-aq','--no-trunc','--filter','label=connect.qa.run='+label]),'inventory').split(/\s+/).filter(Boolean);
  for(const id of owned){assert.match(id,/^[a-f0-9]{64}$/);
    assert.equal(docker(['inspect','--format','{{index .Config.Labels "connect.qa.run"}}',id]).out,label);
    must(docker(['rm','-f','-v',id]),'cleanup');}
  assert.equal(must(docker(['ps','-aq','--filter','label=connect.qa.run='+label]),'cleanup verification'),'');
  assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));assert.ok(path.basename(dir).startsWith('connect-media-revocation-qa-'));
  await fs.rm(dir,{recursive:true,force:true}); console.log('ownedContainersRemaining=0');
}
