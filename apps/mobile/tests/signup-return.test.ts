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
    return Response.json({id:randomUUID()});
  },key);
  const provider=createSupabaseAuthProvider({projectUrl:origin,publishableKey:key,fetch:send,now:Date.now,
    timeoutMs:5000,schedule:(cb,ms)=>{const timer=setTimeout(cb,ms);return ()=>clearTimeout(timer);}});
  const signal=new AbortController().signal;
  try{
    assert.deepEqual(await provider.signUp(input,signal),{status:'submitted'});
    assert.deepEqual(seen,[approved]);
    const init:RequestInit={method:'POST',signal,headers:{apikey:key,accept:'application/json','content-type':'application/json'},
      credentials:'omit',redirect:'error',body:JSON.stringify({email:input.email,password:input.password})};
    for(const path of ['', '?redirect_to=http%3A%2F%2Flocalhost', '?redirect_to=https%3A%2F%2Fother.invalid%2F']){
      await assert.rejects(send(origin+'/auth/v1/signup'+path,init));
    }
    await assert.rejects(send(approved+'&redirect_to=https://other.invalid/',init));
    assert.deepEqual(seen,[approved]);
  }finally{provider.dispose();}
 });
}

test('only a signup fragment at the root is discarded, never used to log in',()=>{
 const replacements:string[]=[];
 const take=(hash:string,pathname='/')=>takeSignupReturn({location:{pathname,hash},
   history:{replaceState:(_state,_unused,url)=>{replacements.push(url);}}});
 for(const type of ['recovery','invite','email_change','magiclink','reauthentication']){
   assert.equal(take('#access_token=unused&type='+type),false);
 }
 assert.equal(take('#type=signup','/v1/membership-invites/'),false);
 assert.equal(take('#type=signup','/primeiro-acesso-adm/'),false);
 assert.equal(take(''),false);
 assert.deepEqual(replacements,[]);
 assert.equal(take('#access_token=unused&type=signup'),true);
 assert.deepEqual(replacements,['/']);
});

test('isolated signup returns only to the site reserved by local Auth',()=>{
  const config=readFileSync(new URL('../../../supabase/config.toml',import.meta.url),'utf8');
  const target=new URL(localSignupRequest(approved));
  assert.equal(target.origin,'http://127.0.0.1:56321');
  assert.equal(target.pathname,'/auth/v1/signup');
  assert.equal(target.searchParams.get('redirect_to'),config.match(/^site_url = "([^"]+)"\s*$/m)?.[1]);
  assert.throws(()=>localSignupRequest(approved+'&redirect_to=https://other.invalid'));
});
