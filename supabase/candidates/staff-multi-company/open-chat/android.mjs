import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {execFileSync} from 'node:child_process';
import {startLocalPostgres} from '../../../tests/local-postgres-harness.mjs';
import {fixtureDatabase,A,B,actor} from './fixture-db.mjs';

const device='emulator-5588', socket='tcp:56487';
const adb=(...args)=>execFileSync('adb',['-s',device,...args],{encoding:'utf8',windowsHide:true}).trim();
assert.equal(adb('emu','avd','name').split(/\r?\n/)[0].trim(),'Connect_Demo_API36');
assert.ok(!adb('reverse','--list').includes(socket));
const db=await startLocalPostgres('native-staff-revocation');
const {setup,as,counters,readRequest}=fixtureDatabase(db);
const controls=createInterface({input:process.stdin,crlfDelay:Infinity});
let server,forwarded=false;
try{
 await setup();
 const dual=process.argv.includes('--dual');
 const sql=async file=>(await readFile(new URL('../../chat-dual-role/'+file,import.meta.url),'utf8')).replaceAll('\r\n','\n');
 await db.sql('moderation-fixture',await sql('moderated-catalog.fixture.sql'));
 await db.sql('reviewed-policy',await sql('install.sql'));
 // Actor 3 started as a customer of both firms. Only Norte approves the staff role.
 await as(3,`select public.request_staff('${A}')`);
 await as(1,`select public.approve_staff('${A}','${actor(3)}')`);
 const inbox=JSON.parse(await as(3,`select public.connect_staff_inbox('${A}',null)`));
 assert.ok(inbox.items.length>0 && inbox.items.every(x=>x.patient_id!==actor(3)));
 const access=await as(3,`select jsonb_build_array(
 exists(select from public.conversations where company_id='${A}' and patient_id='${actor(3)}'),
 exists(select from public.messages where conversation_id='40000000-0000-4000-8000-000000000001'),
 exists(select from public.messages where conversation_id='40000000-0000-4000-8000-000000000002'),
 exists(select from public.messages where conversation_id='40000000-0000-4000-8000-000000000003'))`);
 assert.deepEqual(JSON.parse(access),[false,false,true,true]);
 console.log('PASS PostgreSQL: own conversation/history hidden, other North client and legitimate South conversation visible');
 if(dual){
  const ownId=await as(2,`select public.link_patient('${A}')`);
  assert.match(ownId,/^[0-9a-f-]{36}$/);
  assert.deepEqual(JSON.parse(await as(2,`select public.connect_staff_inbox('${A}',null)`)).items.map(x=>x.patient_id).includes(actor(2)),false);
  assert.equal(await as(2,`select count(*) from public.conversations where id='${ownId}'`),'0');
 }
 server=http.createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://localhost');
   const isRpc=url.pathname.startsWith('/rest/v1/rpc/');
   assert.equal(req.method,isRpc?'POST':'GET');
   let body='';for await(const part of req){body+=part;assert.ok(body.length<=512);}
   const result=url.pathname==='/auth/v1/user'?{id:actor(2),role:'authenticated'}:
    await readRequest(url.pathname,Object.fromEntries(url.searchParams),body?JSON.parse(body):{});
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));
  }catch(e){console.error('Fixture read failed',e.message);res.writeHead(400);res.end();}
 });
 await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
 adb('reverse','--no-rebind',socket,'tcp:'+server.address().port);forwarded=true;
 console.log('READY');
 for await(const command of controls){
  if(command==='dual-done'&&dual){console.log('DUAL_DONE');break;}
  if(command==='revoke'&&!dual){
   assert.equal(counters.revoked,false);assert.equal(counters.southReads,0);
   await as(1,`select public.revoke_staff('${A}','${actor(2)}')`);counters.revoked=true;
   console.log('REVOKED');
  }else if(command==='check'){
   assert.ok(counters.revoked&&counters.denied>0);assert.equal(counters.southReads,0);console.log('CLOSED');
  }else if(command==='finish'){
   assert.ok(counters.revoked&&counters.denied>0&&counters.southReads>0);
   console.log('PASS '+JSON.stringify(counters));break;
  }else throw Error('Unexpected test control');
 }
}finally{
 controls.close();if(forwarded)adb('reverse','--remove',socket);
 server?.close();await db.stop();
}
