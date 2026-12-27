import test from 'node:test';
import assert from 'node:assert/strict';
import {createTextSessionChannel} from '../src/text-session-channel.ts';
import type {SignupReviewCommand} from '../src/signup-review-rpc.ts';
const user='00000000-0000-4000-8000-000000000001',request='00000000-0000-4000-8000-000000000002';
const origin='https://abcdefghijklmnopqrst.supabase.co',read:SignupReviewCommand={name:'my_profile_review',params:{p_request:request}};
function setup(enabled=false){
 const calls:{url:string;init:RequestInit}[]=[],timers=new Map<()=>void,number>();let clock=1000,respond=async()=>Response.json({request_id:request,state:'waiting'});
 const channel=createTextSessionChannel({projectUrl:origin,publishableKey:'sb_publishable_synthetic',enableSignupReview:enabled,now:()=>clock,timeoutMs:100,schedule:(fn,ms)=>{timers.set(fn,ms);return()=>{timers.delete(fn);};},fetch:async(url,init)=>{calls.push({url:String(url),init:init!});return String(url).endsWith('/auth/v1/user')?Response.json({id:user,role:'authenticated'}):respond();}});
 const bind=async(sessionKey='first',token='synthetic.first')=>{const result=await channel.bindSession({userId:user,sessionKey,accessToken:token,expiresAt:5000});assert(result.ok);return result.value;};
 return{channel,calls,timers,bind,setReply:(reply:typeof respond)=>{respond=reply;},expire:()=>{clock=5000;},fireExpiry:()=>{for(const[fn,ms]of [...timers])if(ms===4000)fn();}};
}
const signal=()=>new AbortController().signal;
test('text session review capability is absent by default without new Auth admission',async()=>{
 const s=setup(),lease=await s.bind();assert.equal(lease.signupReview,undefined);assert.equal(s.calls.length,1);assert.equal(s.calls[0].url,origin+'/auth/v1/user');s.channel.signOut();assert.equal(s.timers.size,0);
});
test('opt-in review reuses the single verified lease and pins the endpoint and token',async()=>{
 const s=setup(true),lease=await s.bind();assert(lease.signupReview);
 const result=await lease.signupReview({...read,params:{...read.params,role:'admin',subject_id:user}} as unknown as SignupReviewCommand,signal());
 assert.equal(result.error,null);assert.deepEqual(result.data,{request_id:request,state:'waiting'});
 assert.equal(s.calls.length,2);assert.equal(s.calls.filter(c=>c.url.endsWith('/auth/v1/user')).length,1);
 const call=s.calls[1];assert.equal(call.url,origin+'/rest/v1/rpc/my_profile_review');assert.equal(call.init.method,'POST');assert.equal((call.init.headers as Record<string,string>).Authorization,'Bearer synthetic.first');assert.deepEqual(JSON.parse(call.init.body as string),{p_request:request});
 s.channel.signOut();assert.equal(s.timers.size,0);
});
test('replacement, stale close, expiry and abort cannot borrow another lease review port',async()=>{
 const s=setup(true),first=await s.bind();assert(first.signupReview);const old=first.signupReview;
 const second=await s.bind('second','synthetic.second');assert(second.signupReview);first.close();
 const before=s.calls.length;assert.equal((await old(read,signal())).error?.code,'42501');assert.equal(s.calls.length,before);
 assert.equal((await second.signupReview(read,signal())).error,null);assert.equal((s.calls.at(-1)!.init.headers as Record<string,string>).Authorization,'Bearer synthetic.second');
 const aborted=new AbortController();aborted.abort();const count=s.calls.length;await assert.rejects(second.signupReview(read,aborted.signal),/^Error: Text channel unavailable$/);assert.equal(s.calls.length,count);
 s.expire();s.fireExpiry();assert.equal((await second.signupReview(read,signal())).error?.code,'42501');assert.equal(s.calls.length,count);s.channel.signOut();assert.equal(s.timers.size,0);
});
test('closing an in-flight review suppresses late response and aborts its captured request',async()=>{
 const s=setup(true);let resolve!:(response:Response)=>void,started!:()=>void;const ready=new Promise<void>(r=>{started=r;});
 s.setReply(()=>{started();return new Promise<Response>(r=>{resolve=r;});});const lease=await s.bind();assert(lease.signupReview);
 const pending=lease.signupReview(read,signal());await ready;const requestSignal=s.calls.at(-1)!.init.signal;lease.close();
 assert.equal(requestSignal?.aborted,true);resolve(Response.json({request_id:request,state:'ready',evidence_id:user,expires_at:'2026-11-09T22:00:00Z'}));
 assert.equal((await pending).error?.code,'42501');assert.equal(s.timers.size,0);
});
