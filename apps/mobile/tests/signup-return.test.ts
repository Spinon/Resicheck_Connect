import {localSignupRequest} from './local-signup-request.ts';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSupabaseAuthProvider} from '../../../packages/session/src/supabase-auth-provider.ts';
import {AUTH_DIAGNOSTIC_ORIGIN as origin} from '../src/auth-diagnostic-http.ts';
import {createBasicTextFetch} from '../src/basic-text-http.ts';
import {createPendingRegistrationFetch} from '../src/pending-registration-http.ts';
import {takeSignupReturn} from '../src/signup-return.ts';

const approved=origin+'/auth/v1/signup?redirect_to='+encodeURIComponent('https://connect.resicheck.com.br/');
const key='sb_publishable_'+randomUUID();

for(const boundary of [createPendingRegistrationFetch,createBasicTextFetch]){
 test(boundary.name+' admits only the fixed signup destination',async()=>{
  const seen:string[]=[];
  const input={email:'person@example.invalid',password:randomUUID(),redirect_to:'https://other.invalid/'};
  const send=boundary(async(url,init)=>{
    seen.push(String(url));
    assert.deepEqual(Object.keys(JSON.parse(String(init?.body))).sort(),['email','password']);
    assert.equal(init?.referrerPolicy,'no-referrer');
    return Response.json({id:randomUUID(),identities:seen.length===1?[{provider:'email'}]:[]});
  },key);
  const provider=createSupabaseAuthProvider({projectUrl:origin,publishableKey:key,fetch:send,now:Date.now,
    timeoutMs:5000,schedule:(cb,ms)=>{const timer=setTimeout(cb,ms);return ()=>clearTimeout(timer);}});
  const signal=new AbortController().signal;
  try{
    // A new identity and an obfuscated repeat must have the same public result.
    assert.deepEqual(await provider.signUp(input,signal),{status:'submitted'});
    assert.deepEqual(await provider.signUp(input,signal),{status:'submitted'});
    assert.deepEqual(seen,[approved,approved]);
    const init:RequestInit={method:'POST',signal,headers:{apikey:key,accept:'application/json','content-type':'application/json'},
      credentials:'omit',redirect:'error',body:JSON.stringify({email:input.email,password:input.password})};
    for(const path of ['', '?redirect_to=http%3A%2F%2Flocalhost', '?redirect_to=https%3A%2F%2Fother.invalid%2F']){
      await assert.rejects(send(origin+'/auth/v1/signup'+path,init));
    }
    await assert.rejects(send(approved+'&redirect_to=https://other.invalid/',init));
    assert.deepEqual(seen,[approved,approved]);
  }finally{provider.dispose();}
 });
}

test('login root discards session parameters without authenticating or claiming other flows are signup',()=>{
 const replacements:string[]=[];
 const take=(hash:string,pathname='/',search='')=>takeSignupReturn({location:{pathname,hash,search},
   history:{replaceState:(_state,_unused,url)=>{replacements.push(url);}}});
 for(const path of ['/v1/membership-invites/','/primeiro-acesso-adm/','/recovery/']){
   assert.equal(take('#access_token=unused&type=signup',path),false);
 }
 for(const hash of ['', '#type=recovery','#sucessao=example','#menu'])assert.equal(take(hash),false);
 assert.deepEqual(replacements,[]);
 for(const hash of ['#access_token=unused','#refresh_token=unused&type=other','#type=signup&error=denied']){
   assert.equal(take(hash),false);
 }
 assert.equal(take('','/','?access_token=unused'),false);
 assert.equal(take('#access_token=unused&type=signup'),true);
 assert.deepEqual(replacements,Array(5).fill('/'));
});
test('when history is unavailable, replace the location and stop startup',()=>{
 let next='';
 assert.throws(()=>takeSignupReturn({location:{pathname:'/',hash:'#refresh_token=unused',replace:url=>{next=url;}},
  history:{replaceState(){throw Error('history');}}}),/limpar/);
 assert.equal(next,'/');
});

test('isolated signup returns only to the site reserved by local Auth',()=>{
  const config=readFileSync(new URL('../../../supabase/config.toml',import.meta.url),'utf8');
  const target=new URL(localSignupRequest(approved));
  assert.equal(target.origin,'http://127.0.0.1:56321');
  assert.equal(target.pathname,'/auth/v1/signup');
  assert.equal(target.searchParams.get('redirect_to'),config.match(/^site_url = "([^"]+)"\s*$/m)?.[1]);
  assert.throws(()=>localSignupRequest(approved+'&redirect_to=https://other.invalid'));
});
