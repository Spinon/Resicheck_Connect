// APP-199. One server-side QA job at a time. No user ID or arbitrary URL input.
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const ref='ibdlvlwdzmsrbqadrudb';
const base='https://'+ref+'.supabase.co';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
function requireOk(ok){if(!ok)throw Error('Unexpected exit state');}
export async function finish(run,secret){
  requireOk(uuid.test(run) && secret && typeof secret==='string');
  const admin=async(path,method,body)=>{
    const headers={apikey:secret,'content-type':'application/json'};
    if(!secret.startsWith('sb_secret_'))headers.Authorization='Bearer '+secret;
    const r=await fetch(base+path,{method,headers,body:body&&JSON.stringify(body),
      signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!r.ok)throw Error('Auth or queue unavailable '+r.status);
    return r.status===204?null:r.json();
  };
  const rpc=ack=>admin('/rest/v1/rpc/connect_account_exit_dispatch_v1','POST',{run_id:run,ack});
  const job=await rpc(null);
  if(job.state==='empty')return 'empty';
  requireOk(job.state==='claimed' && uuid.test(job.ticket) && uuid.test(job.subject));
  if(job.completed!==true){
    const path='/auth/v1/admin/users/'+job.subject;
    const user=await admin(path,'GET');
    requireOk(user.id===job.subject && !user.deleted_at && user.app_metadata?.connect_exit_qa===run &&
      /^app199-[a-f0-9]{32}@example[.]invalid$/.test(user.email) && user.role==='authenticated');
    await admin(path,'DELETE',{should_soft_delete:true});
  }
  // PostgreSQL independently verifies Auth's deleted_at. Lost replies return to the leased queue.
  requireOk((await rpc(job.ticket)).state==='completed');
  return job.completed?'reconciled':'completed';
}
export function readCredential(){
  const js=process.env.CONNECT_SUPABASE_CLI_JS;
  const r=spawnSync(js?process.execPath:'supabase',[...(js?[js]:[]),'projects','api-keys','--project-ref',ref,'--reveal','--output','json'],
    {encoding:'utf8',timeout:30000,windowsHide:true});
  requireOk(r.status===0);
  const data=JSON.parse(r.stdout);
  const key=(data.api_keys??data).find(x=>x.name==='service_role' && x.disabled!==true)?.api_key;
  const claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url'));
  requireOk(claims.ref===ref && claims.role==='service_role');
  return key;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    requireOk(process.argv.length===3 && uuid.test(process.argv[2]));
    console.log(await finish(process.argv[2],readCredential()));
  }catch{console.error('APP-199 pending. Check receipt and lease before resuming.');process.exitCode=1;}
}
