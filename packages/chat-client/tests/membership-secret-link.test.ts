import test from'node:test';import assert from'node:assert/strict';
import{createMembershipSecretLinkCodec,createMembershipSecretLinkClient,DEFAULT_MEMBERSHIP_LINK_TTL_SECONDS}from'../src/membership-secret-link.ts';
const id=(n:number)=>'19000000-0000-4000-8000-'+String(n).padStart(12,'0'),company=id(1),invite=id(2),origin='https://connect.example.invalid',fixtureToken='ab'.repeat(32);
const codec=createMembershipSecretLinkCodec({origin}),url=codec.encode({kind:'patient',companyId:company,inviteId:invite,token:fixtureToken});
function fixture(rpc:(command:any,signal:AbortSignal)=>Promise<any>,realRandom=false){
 const context={userId:id(3),sessionKey:'synthetic-session-only',companyId:company};let current:typeof context|null=context,generated=0,filled:Uint8Array|null=null;
 const client=createMembershipSecretLinkClient({context,currentContext:()=>current,origin,rpc,createId:()=>{generated++;return invite;},now:()=>Date.parse('2026-11-18T00:00:00Z'),...(realRandom?{}:{randomFill:(bytes:Uint8Array)=>{filled=bytes;bytes.fill(0xab);}})});
 return{client,generated:()=>generated,filled:()=>filled,replace:()=>{current={...context};}};
}
const receipt=(state='ready',extra={})=>({inviteId:invite,companyId:company,kind:'patient',expiresAt:'2026-11-25T00:00:00Z',state,...extra});
test('secret links keep role/company binding and reject ambiguous URLs without changing public company links',()=>{
 assert.deepEqual(codec.parse(url),{kind:'patient',companyId:company,inviteId:invite,token:fixtureToken});
 for(const changed of[url+'?x=1',url.replace('https:','http:'),url.replace('connect.example.invalid','other.example.invalid'),url.replace('/patient/','/manager/'),url.replace('#token=','#token=%'),url+'/extra'])assert.throws(()=>codec.parse(changed),/Invitation unavailable/);
 assert.throws(()=>codec.parse(origin+'/v1/patient-companies/'+company),/Invitation unavailable/);
 assert(!JSON.stringify(codec).includes(fixtureToken));
});
test('issuer defaults to seven days, shares only after receipt and revokes without exposing secrets in snapshots',async()=>{
 const calls:any[]=[],f=fixture(async c=>{calls.push(c);return{data:receipt(c.name.startsWith('revoke')?'revoked':'ready'),error:null};});
 assert(await f.client.issue('patient'));assert.equal(calls[0].params.p_ttl_seconds,DEFAULT_MEMBERSHIP_LINK_TTL_SECONDS);assert.equal(f.generated(),1);
 assert(f.filled()!.every(x=>x===0));assert(!JSON.stringify(f.client.snapshot()).includes(fixtureToken));let shared='';
 assert(await f.client.share(async u=>{shared=u;}));assert.equal(shared,url);
 assert(await f.client.revoke());assert.equal(f.client.snapshot().phase,'revoked');
 assert.equal(await f.client.share(async()=>{assert.fail('Revoked link must not share');}),false);
 f.client.close();
});
test('lost issuance acknowledgment retries the identical request/token/expiry budget without new generation',async()=>{
 let first=true;const calls:any[]=[],f=fixture(async c=>{calls.push(c);if(first){first=false;throw Error('Synthetic lost acknowledgment');}return{data:receipt(),error:null};});
 assert.equal(await f.client.issue('patient',3600),false);assert.equal(f.client.snapshot().phase,'uncertain');
 assert.equal(await f.client.issue('staff'),false);assert(await f.client.retryIssue());assert.equal(f.generated(),1);assert.equal(calls[0],calls[1]);assert.equal(calls[1].params.p_ttl_seconds,3600);f.client.close();
});
test('acceptance needs the same current session/company and an exact server acknowledgment; context loss retires secrets',async()=>{
 let calls=0,resolve!:(v:any)=>void;const f=fixture(async()=>{calls++;return new Promise(r=>{resolve=r;});});
 assert.equal(await f.client.accept(url.replace(company,id(99))),null);assert.equal(calls,0);
 const pending=f.client.accept(url);f.replace();resolve({data:{inviteId:invite,companyId:company,kind:'patient',state:'active',conversationId:id(7)},error:null});
 assert.equal(await pending,null);assert.equal(f.client.snapshot().phase,'paused');assert.equal(await f.client.issue('patient'),false);
 const wrong=fixture(async()=>({data:{inviteId:invite,companyId:id(88),kind:'patient',state:'active',conversationId:id(7)},error:null}));
 assert.equal(await wrong.client.accept(url),null);assert.equal(wrong.client.snapshot().phase,'uncertain');wrong.client.close();
 const ok=fixture(async()=>({data:{inviteId:invite,companyId:company,kind:'patient',state:'active',conversationId:id(7)},error:null}));
 assert.equal((await ok.client.accept(url))?.conversationId,id(7));ok.client.close();
});
test('default random source uses platform crypto only and never falls back to weak randomness',async()=>{
 let validSecret=false;const f=fixture(async c=>{const token=c.params.p_token;validSecret=typeof token==='string'&&/^[0-9a-f]{64}$/.test(token);return{data:receipt(),error:null};},true);
 assert(await f.client.issue('patient'));assert(validSecret);f.client.close();
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'crypto');let network=0;
 try{Object.defineProperty(globalThis,'crypto',{value:undefined,configurable:true});const unavailable=fixture(async()=>{network++;return{data:null,error:null};},true);assert.equal(await unavailable.client.issue('patient'),false);assert.equal(network,0);unavailable.client.close();}
 finally{if(descriptor)Object.defineProperty(globalThis,'crypto',descriptor);}
});

test('noncanonical expiry is refused and mutating the same context object retires the candidate',async()=>{
 const malformed=fixture(async()=>({data:receipt('ready',{expiresAt:'November 25, 2026'}),error:null}));
 assert.equal(await malformed.client.issue('patient'),false);assert.equal(malformed.client.snapshot().phase,'uncertain');malformed.client.close();
 const context={userId:id(3),sessionKey:'synthetic',companyId:company};let calls=0;
 const client=createMembershipSecretLinkClient({context,currentContext:()=>context,origin,rpc:async()=>{calls++;return{data:receipt(),error:null};},createId:()=>invite,now:()=>0,randomFill:b=>{b.fill(0xab);}});
 context.companyId=id(4);assert.equal(await client.issue('patient'),false);assert.equal(calls,0);assert.equal(client.snapshot().phase,'paused');
});
