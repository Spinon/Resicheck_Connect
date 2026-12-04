import assert from 'node:assert/strict';
import http from 'node:http';
import {createHmac} from 'node:crypto';
import {createImageTransfer} from './packages/chat-client/src/image-transfer.ts';
import {resolveActiveExperience} from './active-experience.ts';
import {photo,hash,north,south,chat,otherChat,message,attachment,email} from './photo.mjs';
const base='http://127.0.0.1', pub='sb_publishable_local_qa';
const stats={signedReads:0,storageBytes:0};
const authorizeFailures=[];
let southConversationReads=0;
const gateway=http.createServer((req,res)=>{
  if(req.url.startsWith('/rest/v1/conversations?') && req.url.includes(south))southConversationReads++;
  const routes=[['/functions/v1/',9000,'/functions/v1/'],['/rest/v1/',3000,'/'],['/auth/v1/',9999,'/'],['/storage/v1/',5000,'/']];
  const route=routes.find(([prefix])=>req.url.startsWith(prefix));
  if(!route){res.writeHead(404).end();return;}
  const headers={...req.headers,host:'127.0.0.1'};
  const signed=req.url.startsWith('/storage/v1/s3/');
  if(signed && (!headers.authorization?.startsWith('AWS4-HMAC-SHA256 ')||!headers['x-amz-security-token'])){
    res.writeHead(403).end();return;
  }
  if(signed)stats.signedReads++;
  const upstream=http.request({hostname:'127.0.0.1',port:route[1],path:route[2]+req.url.slice(route[0].length),method:req.method,headers},r=>{
    if(req.url==='/rest/v1/rpc/authorize_connect_image_transfer_v1' && r.statusCode>=400){
      let errorBody='';r.on('data',b=>{if(errorBody.length<4096)errorBody+=b;});
      r.on('end',()=>{try{authorizeFailures.push(JSON.parse(errorBody).code);}catch{authorizeFailures.push(null);}});
    }
    if(signed && r.statusCode===200)r.on('data',chunk=>{stats.storageBytes+=chunk.length;});
    if(r.statusCode>=400)console.log('HTTP',route[0],signed?'signed GET':req.url.split('?')[0].split('/').at(-1),r.statusCode);
    res.writeHead(r.statusCode,r.headers);r.pipe(res);
  });
  upstream.on('error',()=>res.writeHead(502).end());req.pipe(upstream);
});
await new Promise((ok,no)=>gateway.once('error',no).listen(80,'127.0.0.1',ok));
async function login(role,signup=false){
  const response=await fetch(base+'/auth/v1/'+(signup?'signup':'token?grant_type=password'),{method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify({email:email(role),
      password:createHmac('sha256',process.env.QA_PASSWORD).update(role).digest('hex')})});
  assert.equal(response.status,200,'GoTrue '+role);return response.json();
}
try{
  if(process.argv[2]==='accounts'){
    for(const role of ['manager','staff','patient'])await login(role,true);
  } else {
    const staff=await login('staff'), manager=await login('manager'), patient=await login('patient');
    const headers=u=>({authorization:'Bearer '+u.access_token,apikey:pub,'content-type':'application/json'});
    const object=await fetch(base+'/storage/v1/object/connect-private-images/q/'+attachment,{method:'POST',
      headers:{...headers(patient),'content-type':'image/png','x-upsert':'false'},body:photo});
    assert.equal(object.status,200,'create the single synthetic object');
    const directory=async()=>{
      const r=await fetch(base+'/rest/v1/memberships?select=company_id,role,state&user_id=eq.'+staff.user.id,{headers:headers(staff)});
      assert.equal(r.status,200);
      return {stage:'ready',directoryLoaded:true,busy:false,memberCursor:null,staffCompanies:'directory-v1',
        members:(await r.json()).map(m=>({companyId:m.company_id,role:m.role,state:m.state,name:m.company_id===north?'Norte':'Sul'}))};
    };
    const choice=resolveActiveExperience(staff.user.id,await directory(),false);
    assert.equal(choice.state,'choose'); assert.equal(choice.choices.length,2);
    const active=choice.choices.find(c=>c.companyId===north);assert.ok(active);
    const observed=[];
    const transfer=createImageTransfer({enabled:true,origin:base,publishableKey:pub,userId:staff.user.id,
      current:()=>true,token:()=>staff.access_token,digest:async b=>hash(b),timeoutMs:8000,
      fetch:async(url,init)=>{const r=await fetch(url,init);
        if(url.endsWith('/read')){
          const bytes=new Uint8Array(await r.clone().arrayBuffer());
          observed.push({status:r.status,type:r.headers.get('content-type'),bodyBytes:bytes.length,
            imageBytes:bytes.length && r.headers.get('content-type')==='image/png'?bytes.length:0,
            errorKind:r.status!==200 ? JSON.parse(new TextDecoder().decode(bytes)).status : null});
        }
        return r;},
      schedule:(fn,ms)=>{const t=setTimeout(fn,ms);return ()=>clearTimeout(t);}});
    try{
      const cmd={companyId:north,conversationId:chat,messageId:message};
      const result=await transfer.read(cmd,new AbortController().signal);
      assert.equal(hash(result.bytes),hash(photo)); assert.deepEqual(stats,{signedReads:1,storageBytes:photo.length});
      const revoke=await fetch(base+'/rest/v1/rpc/revoke_staff',{method:'POST',headers:headers(manager),
        body:JSON.stringify({p_company:north,p_user:staff.user.id})});assert.ok(revoke.ok,'revoke_staff '+revoke.status);
      await assert.rejects(transfer.read(cmd,new AbortController().signal));
      const deny=observed[1];
      assert.ok(deny.status>=400 && ['refused','unavailable'].includes(deny.errorKind) && deny.imageBytes===0);
      assert.deepEqual(authorizeFailures,['P0001']);
      assert.deepEqual(stats,{signedReads:1,storageBytes:photo.length});
      const refreshed=await directory();
      assert.equal(refreshed.members.find(m=>m.companyId===north).state,'revoked');
      const after=resolveActiveExperience(staff.user.id,refreshed,false,active);
      assert.equal(after.state,'choose');assert.deepEqual(after.choices.map(c=>c.companyId),[south]);
      assert.equal(southConversationReads,0);
      const selected=resolveActiveExperience(staff.user.id,refreshed,false,after.choices[0]);
      assert.equal(selected.experience.companyId,south);
      const response=await fetch(base+'/rest/v1/conversations?select=id,company_id,patient_id&company_id=eq.'+selected.experience.companyId,{headers:headers(staff)});
      assert.equal(response.status,200);assert.deepEqual((await response.json()).map(c=>c.id),[otherChat]);
      assert.equal(southConversationReads,1);
      console.log(JSON.stringify({northBefore:observed[0],sha256:hash(photo),northAfter:deny,...stats,
        authorizationFailure:authorizeFailures[0],southReadsBeforeChoice:0,southReadsAfterChoice:southConversationReads,
        southAfterRevocation:after.state,southAfterSelection:response.status}));
    }finally{transfer.close();}
  }
}finally{gateway.closeAllConnections();await new Promise(ok=>gateway.close(ok));}
