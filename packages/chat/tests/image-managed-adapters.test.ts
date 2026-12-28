import test from'node:test';import assert from'node:assert/strict';
import{createImageSqlVerifier}from'../src/image-sql-executor.ts';import{createPrivateImageStorage}from'../src/image-private-storage.ts';import{createImageBackendFactory}from'../src/image-backend-factory.ts';
const id=(n:number)=>'00520000-0000-4000-8000-'+String(n).padStart(12,'0'),scope={companyId:id(2),conversationId:id(3)},claims={sub:id(1),session_id:id(4),role:'authenticated' as const,aud:'authenticated' as const,iss:'https://ibdlvlwdzmsrbqadrudb.supabase.co/auth/v1',exp:2000},command={name:'image_catalog_authorize' as const,params:{p_company:scope.companyId,p_conversation:scope.conversationId}};
const signal=()=>new AbortController().signal;
function poolFixture(failRollback=false){const queries:string[]=[],releases:boolean[]=[];let connect=0,fail=false;
 return{queries,releases,get connections(){return connect;},set fail(v:boolean){fail=v;},pool:{connect:async()=>{connect++;return{query:async(sql:string)=>{queries.push(sql);if(fail&&(sql.startsWith('SELECT private.')||failRollback&&sql==='ROLLBACK'))throw Error('private database details');return{rows:sql.startsWith('SELECT private.')?[{value:{userId:claims.sub}}]:[]};},release:(destroy?:boolean)=>{releases.push(!!destroy);}};}}};
}
test('SQL OFF, bad claims and banned functions never obtain a connection',async()=>{
 const f=poolFixture(),off=createImageSqlVerifier({verifyJwt:async()=>claims,pool:f.pool,now:()=>1000});await assert.rejects(off('synthetic'));
 const verify=createImageSqlVerifier({enabled:true,verifyJwt:async()=>claims,pool:f.pool,now:()=>1000}),session=await verify('synthetic');await assert.rejects(session.call({name:'image_record_inspection' as never,params:{}},signal()));await assert.rejects(session.call({...command,params:{...command.params,sql:'GRANT ALL'}},signal()));assert.equal(f.connections,0);session.close();
});
test('SQL fixed role and bound claims are transaction-local; failures rollback and sanitize',async()=>{
 const f=poolFixture(),verify=createImageSqlVerifier({enabled:true,verifyJwt:async()=>claims,pool:f.pool,now:()=>1000}),session=await verify('synthetic');
 assert.deepEqual(await session.call(command,signal()),{userId:claims.sub});assert(f.queries.includes('SET LOCAL ROLE connect_image_backend'));assert.equal(f.queries.at(-1),'COMMIT');f.fail=true;await assert.rejects(session.call(command,signal()),{message:'Image unavailable'});assert.equal(f.queries.at(-1),'ROLLBACK');assert.deepEqual(f.releases,[false,false]);session.close();
});
test('failed rollback destroys pooled client; expiry after connect cannot start a business transaction',async()=>{
 const f=poolFixture(true),verify=createImageSqlVerifier({enabled:true,verifyJwt:async()=>claims,pool:f.pool,now:()=>1000}),session=await verify('synthetic');f.fail=true;await assert.rejects(session.call(command,signal()));assert.deepEqual(f.releases,[true]);session.close();
 let now=1000;const late=poolFixture(),wrapped={connect:async()=>{const client=await late.pool.connect();now=40000;return client;}},lease=await createImageSqlVerifier({enabled:true,verifyJwt:async()=>claims,pool:wrapped,now:()=>now})('synthetic');await assert.rejects(lease.call(command,signal()));assert.equal(late.queries.length,0);assert.equal(late.releases.length,1);lease.close();
});
test('separate Storage refuses public/admin credentials, foreign scope and unsafe paths before fetch',async()=>{
 let calls=0;const bytes=new Uint8Array([1]),descriptor={...scope,attachmentId:id(5),objectKey:'q/'+id(6),sha256:'a'.repeat(64),byteLength:1,mime:'image/png' as const},make=(key:string)=>createPrivateImageStorage({enabled:true,...scope,current:()=>true,headers:()=>({apikey:key,authorization:'Bearer synthetic.signature.token'}),fetch:async()=>{calls++;throw Error();},schedule:()=>()=>{},timeoutMs:1000});
 const admin=make('sb_secret_not_allowed');await assert.rejects(admin.readPrivate(descriptor,signal()));admin.close();const own=make('sb_publishable_fixture');await assert.rejects(own.readPrivate({...descriptor,companyId:id(9)},signal()));await assert.rejects(own.readPrivate({...descriptor,objectKey:'../audio/file'},signal()));assert.equal(calls,0);assert.equal(bytes[0],1);own.close();
});
test('OFF backend factory does not contact Auth, Storage or SQL',async()=>{
 const f=poolFixture();let calls=0;const open=createImageBackendFactory({publishableKey:'sb_publishable_fixture',pool:f.pool,fetch:async()=>{calls++;throw Error();},now:()=>1000,schedule:()=>()=>{},timeoutMs:1000});await assert.rejects(open('synthetic',scope,signal()));assert.equal(calls,0);assert.equal(f.connections,0);
});

test('image S3 configuration refuses privileged or foreign keys and stays OFF without I/O',async()=>{
 const {createImageS3Read}=await import('../src/image-s3-read.ts');let calls=0;const jwt=(v:unknown)=>Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify(v)).toString('base64url')+'.synthetic';
 const opts={fetch:(async()=>{calls++;throw Error();})as typeof fetch,now:()=>1000};
 for(const value of [{role:'service_role',ref:'ibdlvlwdzmsrbqadrudb',exp:2000},{role:'anon',ref:'foreign',exp:2000},{role:'anon',ref:'ibdlvlwdzmsrbqadrudb',exp:0}])assert.throws(()=>createImageS3Read({...opts,enabled:true,publicAnonKey:jwt(value)}));
 const off=createImageS3Read(opts);await assert.rejects(off.read({}as never,'synthetic',signal()));assert.equal(calls,0);
});
test('image S3 refuses object-path traversal and non-user session before fetch',async()=>{
 const {createImageS3Read}=await import('../src/image-s3-read.ts');let calls=0;const jwt=(v:unknown)=>Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify(v)).toString('base64url')+'.synthetic',read=createImageS3Read({enabled:true,publicAnonKey:jwt({role:'anon',ref:'ibdlvlwdzmsrbqadrudb',exp:2000}),now:()=>1000,fetch:(async()=>{calls++;throw Error();})as typeof fetch});
 const d={...scope,messageId:id(7),attachmentId:id(5),objectKey:'../audio/object',sha256:'a'.repeat(64),byteLength:1,mime:'image/png' as const,width:1,height:1,mode:'original' as const};
 await assert.rejects(read.read(d,jwt(claims),signal()));await assert.rejects(read.read({...d,objectKey:'q/'+id(6)},jwt({...claims,role:'service_role'}),signal()));assert.equal(calls,0);
});
