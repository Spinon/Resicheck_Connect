// Isolated configuration smoke. Does not provision a membership or publish media.
import {execFileSync} from 'node:child_process';
import {createHmac,randomBytes} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {prepare} from './prepare.mjs';
import {createImageTransfer} from '../../packages/chat-client/src/image-transfer.ts';
import {IMAGE_ORIGIN} from '../../packages/chat-client/src/image-contract.ts';
import {createImageEdgeHandler} from '../../packages/chat/src/image-edge-handler.ts';

const local='http://127.0.0.1';
const publishableKey='sb_publishable_local_qa';
const noNetwork=()=>assert.fail('A validação de origem deve anteceder a rede');
const client={publishableKey,timeoutMs:1000,userId:'04000000-0000-4000-8000-000000000001',fetch:noNetwork};
assert.ok(createImageTransfer({...client,origin:IMAGE_ORIGIN}));
assert.throws(()=>createImageTransfer({...client,origin:local}));
const notices=[];
const config={enabled:false,publishableKeys:JSON.stringify({default:publishableKey}),
  fetch:noNetwork,now:Date.now,observe:code=>notices.push(code)};
createImageEdgeHandler({...config,projectUrl:IMAGE_ORIGIN});
assert.deepEqual(notices,[]);
const production=createImageEdgeHandler({...config,projectUrl:local});
assert.deepEqual(notices,['image-startup-configuration-unavailable']);
assert.equal((await production(new Request(local))).status,503);

const docker=(args,options={})=>execFileSync('docker',['--context','desktop-linux',...args],
  {encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe'],...options}).trim();
const edge='public.ecr.aws/supabase/edge-runtime:v1.74.2';
const probe='public.ecr.aws/supabase/storage-api:v1.65.1';
for(const image of [edge,probe]) docker(['image','inspect',image,'--format','{{.Id}}']);
const run=['run','--pull','never','--read-only','--cap-drop','ALL','--security-opt',
  'no-new-privileges','--pids-limit','192','--memory','384m','--log-driver','none'];
const dir=await prepare();
const name='connect-qa-media-'+randomBytes(8).toString('hex');
let id;
try {
  await fs.copyFile(new URL('./main.ts.template',import.meta.url),path.join(dir,'index.ts'));
  await fs.copyFile(new URL('./probe.mjs',import.meta.url),path.join(dir,'probe.mjs'));
  // Synthetic anonymous binding for startup only. No issued user session.
  const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const payload=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role:'anon',ref:'connect-media-revocation-qa',
    exp:Math.floor(Date.now()/1000)+90});
  const key=randomBytes(32);
  const anonymous=payload+'.'+createHmac('sha256',key).update(payload).digest('base64url');
  key.fill(0);
  const mount=['--mount','type=bind,src='+dir+',dst=/qa,readonly'];
  id=docker([...run,'-d','--name',name,'--label','connect.qa.run='+name,'--network','none',
    ...mount,'--tmpfs','/tmp:rw,nosuid,nodev,size=96m','-e','DENO_DIR=/tmp/deno',
    '-e','SUPABASE_URL=http://127.0.0.1','-e','SUPABASE_PUBLISHABLE_KEYS={"default":"sb_publishable_local_qa"}',
    '-e','QA_PUBLIC_ANON',edge,'start','--ip','127.0.0.1','--port','80','--main-service','/qa'],
    {env:{...process.env,QA_PUBLIC_ANON:anonymous}});
  assert.match(id,/^[0-9a-f]{64}$/);
  assert.equal(docker(['inspect','--format','{{.HostConfig.NetworkMode}}',id]),'none');
  console.log(docker([...run,'--rm','--label','connect.qa.run='+name,'--network','container:'+id,...mount,
    '--entrypoint','node',probe,'/qa/probe.mjs']));
} finally {
  try {
    if(id && /^[0-9a-f]{64}$/.test(id)){
      assert.equal(docker(['inspect','--format','{{index .Config.Labels "connect.qa.run"}}',id]),name);
      docker(['rm','-f','-v',id]);
    }
    assert.equal(docker(['ps','-aq','--filter','label=connect.qa.run='+name]),'');
  } finally {
    assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));
    assert.ok(path.basename(dir).startsWith('connect-media-revocation-qa-'));
    await fs.rm(dir,{recursive:true,force:true});
  }
}
