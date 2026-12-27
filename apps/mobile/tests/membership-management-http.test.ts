import test from 'node:test';import assert from 'node:assert/strict';
import {createMembershipManagementFetch} from '../src/membership-management-http.ts';
import {AUTH_DIAGNOSTIC_ORIGIN as origin} from '../src/auth-diagnostic-http.ts';
const key='sb_publishable_management_boundary_only',co='d1000000-0000-4000-8000-000000000001',user='a1000000-0000-4000-8000-000000000001';
const failure={message:'Membership management connection unavailable'};
const options=(body:unknown):RequestInit=>({method:'POST',headers:{apikey:key,Accept:'application/json',Authorization:'Bearer fixture.management.token','Accept-Profile':'public','Content-Type':'application/json','Content-Profile':'public'},body:JSON.stringify(body),signal:new AbortController().signal,redirect:'error',credentials:'omit'});
const route=(name:string)=>origin+'/rest/v1/rpc/'+name;
test('six reviewed management commands relay canonical requests and 200/204 responses without interpreting void as failure',async()=>{
 const calls:{url:string;init:RequestInit}[]=[];const response=new Response(null,{status:204});
 const fetch=createMembershipManagementFetch(async(url,init)=>{calls.push({url:String(url),init:init!});return response;},key);
 for(const [name,p] of [['search_connect_companies',{p_query:'Synthetic',p_after:null}],['managed_connect_staff',{p_company:co,p_after:null}],['link_patient',{p_company:co}],['request_staff',{p_company:co}],['approve_staff',{p_company:co,p_user:user}],['revoke_staff',{p_company:co,p_user:user}]] as const)assert.equal(await fetch(route(name),options(p)),response);
 assert.equal(calls.length,6);for(const call of calls){assert.equal(call.init.cache,'no-store');assert.equal(call.init.referrerPolicy,'no-referrer');assert.equal(new Headers(call.init.headers).get('cache-control'),'no-store');assert.equal(call.init.redirect,'error');assert.equal(call.init.credentials,'omit');}
});
test('exact canonical payload rejects caller roles/subjects, duplicate keys, alternate encoding, malformed identifiers and extra projections before dispatch',async()=>{
 let calls=0;const fetch=createMembershipManagementFetch(async()=>{calls++;return Response.json({});},key);
 for(const body of [{p_company:co,p_user:user,role:'manager'},{p_company:co,p_user:user,subject:user},{p_company:'bad',p_user:user},{p_company:null,p_user:user},{p_company:co,p_user:user,p_after:null}])await assert.rejects(fetch(route('approve_staff'),options(body)),failure);
 for(const body of ['{"p_company":"'+co+'","p_user":"'+user+'","p_user":"'+user+'"}',JSON.stringify({p_user:user,p_company:co}),' '+JSON.stringify({p_company:co,p_user:user}),JSON.stringify([co]),'null'])await assert.rejects(fetch(route('approve_staff'),{...options({}),body}),failure);
 for(const body of [{p_query:'x',p_after:null},{p_query:'x'.repeat(81),p_after:null},{p_query:'Synthetic',p_after:'bad'}])await assert.rejects(fetch(route('search_connect_companies'),options(body)),failure);
 assert.equal(calls,0);
});
test('unreviewed capability route negatives are in-memory only and never invoke native I/O',async()=>{
 let calls=0;const fetch=createMembershipManagementFetch(async()=>{calls++;return Response.json({});},key);
 for(const name of ['accept_staff_invite','issue_staff_link_invite_v1','accept_staff_link_invite_v2','set_notification_preferences_v1','send_text','set_message_importance_v1','arbitrary'])await assert.rejects(fetch(route(name),options({})),failure);
 for(const url of [origin.replace('https:','http:')+'/rest/v1/rpc/link_patient',origin+'.example.invalid/rest/v1/rpc/link_patient',route('link_patient')+'?x=1',origin+'/rest/v1/rpc/%6cink_patient',origin+'/rest/v1/memberships',origin+'/storage/v1/object/private'])await assert.rejects(fetch(url,options({p_company:co})),failure);
 assert.equal(calls,0);
});
test('management always requires public project key, subject bearer, public schema and no ambient headers/cookies',async()=>{
 let calls=0;const fetch=createMembershipManagementFetch(async()=>{calls++;return Response.json({});},key);const init=options({p_company:co});
 const headerPatches:Record<string,string>[]=[{apikey:'sb_secret_forbidden'},{Authorization:'Bearer sb_secret_forbidden'},{Cookie:'fixture=never'},{'Content-Profile':'private'},{'Accept-Profile':'private'},{Accept:'*/*'},{'X-Actor':user}];
 for(const patch of headerPatches)await assert.rejects(fetch(route('link_patient'),{...init,headers:{...(init.headers as Record<string,string>),...patch} as Record<string,string>}),failure);
 for(const patch of [{method:'GET'},{method:'DELETE'},{redirect:'follow'},{credentials:'include'},{signal:undefined},{body:'x'.repeat(12001)}])await assert.rejects(fetch(route('link_patient'),{...init,...patch} as RequestInit),failure);
 const cancelled=new AbortController();cancelled.abort();await assert.rejects(fetch(route('link_patient'),{...init,signal:cancelled.signal}),failure);assert.equal(calls,0);
});
test('existing bounded reads and Auth calls retain the read boundary without broadening writes',async()=>{
 const calls:string[]=[];const fetch=createMembershipManagementFetch(async(url)=>{calls.push(String(url));return Response.json({});},key);
 await fetch(route('my_connect_memberships'),options({p_after_company:null,p_after_role:null}));await fetch(route('my_connect_staff_employer'),options({}));
 const auth=options({email:'synthetic@example.invalid',password:'not-a-real-password'});auth.headers={apikey:key,Accept:'application/json','Content-Type':'application/json'};await fetch(origin+'/auth/v1/token?grant_type=password',auth);
 assert.equal(calls.length,3);
});
test('native network failures remain generic and configuration/Request objects fail before I/O',async()=>{
 assert.throws(()=>createMembershipManagementFetch(undefined as never,key),failure);assert.throws(()=>createMembershipManagementFetch(fetch,'sb_secret_forbidden'),failure);
 let calls=0;const fetcher=createMembershipManagementFetch(async()=>{calls++;throw Error('Private injected diagnostic');},key);await assert.rejects(fetcher(route('link_patient'),options({p_company:co})),failure);assert.equal(calls,1);
 await assert.rejects(fetcher(new Request(route('link_patient')),options({p_company:co})),failure);assert.equal(calls,1);
});
