// The app's own provider and HTTP boundary against a real GoTrue.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {createSupabaseAuthProvider} from '../../packages/session/src/supabase-auth-provider.ts';
import {createBasicTextFetch} from '../../apps/mobile/src/basic-text-http.ts';
import {AUTH_DIAGNOSTIC_ORIGIN as origin} from '../../apps/mobile/src/auth-diagnostic-http.ts';
import {AUTH,startStack} from './stack.mjs';

const key='sb_publishable_'+randomBytes(16).toString('hex');
const signal=()=>AbortSignal.timeout(15000);
const code=value=>error=>{assert.equal(error.code,value);return true;};
function client(){
  const seen=[];
  // Only the origin changes. Paths, bodies and answers are the app's own.
  const network=async(url,init)=>{const path=String(url).slice((origin+'/auth/v1').length);const r=await fetch(AUTH+path,{method:init.method,headers:init.headers,body:init.body,signal:init.signal});seen.push(init.method+' '+path+' '+r.status);return new Response(r.status===204?null:await r.arrayBuffer(),{status:r.status,headers:r.headers});};
  const provider=createSupabaseAuthProvider({projectUrl:origin,publishableKey:key,fetch:createBasicTextFetch(network,key),now:Date.now,timeoutMs:15000,
    schedule:(fn,ms)=>{const t=setTimeout(fn,ms);return()=>clearTimeout(t);}});
  return{provider,seen};
}
function totp(secret){
  const bits=[...secret].map(c=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0')).join('');
  const raw=Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2))),step=Buffer.alloc(8);step.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const h=createHmac('sha1',raw).update(step).digest(),at=h[19]&15;return String((h.readUInt32BE(at)&0x7fffffff)%1e6).padStart(6,'0');
}

test('password reset against real Auth',async t=>{
  const qa=await startStack();t.after(()=>qa.stop());
  const next=()=>randomBytes(12).toString('hex');

  await t.test('code changes the password once, ends old sessions and opens none',async()=>{
    const person=await qa.account(),{provider,seen}=client(),password=next();
    const old=await provider.signIn(person,signal());
    assert.deepEqual(await provider.passwordReset.request(person.email,signal()),{status:'submitted'});
    const received=await qa.code(person.email);assert.match(received,/^\d{6}$/);
    assert(!/verify\?|token_hash|http/.test(qa.messages.at(-1).body),'The e-mail must not carry a link');
    const wrong=received==='000000'?'000001':'000000';
    await assert.rejects(provider.passwordReset.confirm({code:wrong,password},signal()),code('otp_expired'));
    assert.equal(provider.passwordReset.codeAccepted(),false);
    await provider.signIn(person,signal());
    assert.deepEqual(await provider.passwordReset.confirm({code:received,password},signal()),{status:'changed'});
    assert.equal(provider.passwordReset.codeAccepted(),false);
    await assert.rejects(provider.signIn(person,signal()),code('invalid_credentials'));
    await assert.rejects(provider.refresh(old.refreshToken,signal()));
    assert.equal((await provider.signIn({email:person.email,password},signal())).userId,old.userId);
    provider.passwordReset.useCode(person.email);
    await assert.rejects(provider.passwordReset.confirm({code:received,password:next()},signal()),code('otp_expired'));
    assert(seen.includes('POST /logout?scope=local 204'),'The one-purpose session is ended');
    provider.dispose();
  });

  await t.test('existing, unknown and repeated requests look the same',async()=>{
    const person=await qa.account(),{provider}=client(),unknown='ninguem-'+next()+'@example.test',before=qa.messages.length;
    const receipts=[];for(const email of [person.email,person.email,unknown,unknown])receipts.push(await provider.passwordReset.request(email,signal()));
    assert(receipts.every(r=>JSON.stringify(r)==='{"status":"submitted"}'));
    assert.equal(qa.messages.slice(before).some(m=>m.to===unknown),false);
    for(const email of [person.email,unknown]){
      provider.passwordReset.useCode(email);
      await assert.rejects(provider.passwordReset.confirm({code:'000000',password:next()},signal()),code('otp_expired'));
    }
    provider.dispose();
  });

  await t.test('a weak or repeated password keeps the accepted code for another try',async()=>{
    const person=await qa.account(),{provider}=client(),password=next();
    await provider.passwordReset.request(person.email,signal());const received=await qa.code(person.email);
    await assert.rejects(provider.passwordReset.confirm({code:received,password:'abc'},signal()),code('weak_password'));
    assert.equal(provider.passwordReset.codeAccepted(),true);
    await assert.rejects(provider.passwordReset.confirm({code:'',password:person.password},signal()),code('same_password'));
    await provider.passwordReset.confirm({code:'',password},signal());
    await provider.signIn({email:person.email,password},signal());provider.dispose();
  });

  await t.test('an e-mailed code cannot replace the second factor',async()=>{
    const person=await qa.account(),{provider}=client();
    const session=await provider.signIn(person,signal());
    const factor=(await qa.call('/factors',{factor_type:'totp',friendly_name:'qa'},session.accessToken)).body;
    const challenge=(await qa.call('/factors/'+factor.id+'/challenge',{},session.accessToken)).body;
    assert.equal((await qa.call('/factors/'+factor.id+'/verify',{challenge_id:challenge.id,code:totp(factor.totp.secret)},session.accessToken)).status,200);
    await provider.passwordReset.request(person.email,signal());
    await assert.rejects(provider.passwordReset.confirm({code:await qa.code(person.email),password:next()},signal()),code('insufficient_aal'));
    assert.equal(provider.passwordReset.codeAccepted(),false);
    await provider.signIn(person,signal());provider.dispose();
  });
});

test('Auth own cooldown on an existing account stays hidden',async t=>{
  const qa=await startStack({maxFrequency:'60s'});t.after(()=>qa.stop());
  const person=await qa.account(),{provider,seen}=client();
  for(let i=0;i<2;i++)assert.deepEqual(await provider.passwordReset.request(person.email,signal()),{status:'submitted'});
  assert.deepEqual(seen,['POST /recover 200','POST /recover 429']);
  provider.dispose();
});
