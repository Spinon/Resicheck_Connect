import test from 'node:test';
import assert from 'node:assert/strict';
import {patientCompanyPreference,openPatientDefault} from '../src/patient-company-preference.ts';
const id=(n:number)=>'12000000-0000-4000-8000-'+String(n).padStart(12,'0');
const clinic=(n:number)=>({companyId:id(n),conversationId:id(n+10),role:'patient' as const,state:'active' as const,name:'Clínica '+n,address:'',phone:''});
const a=clinic(1),b=clinic(2),user=id(5);
function memory(){const m=new Map<string,string>();return {read:(k:string)=>m.get(k)??null,write:(k:string,v:string)=>{m.set(k,v);}};}
test('the first active company survives a new membership, unrelated account and repeated reads',()=>{
 const store=memory(),pref=patientCompanyPreference;
 assert.equal(pref(store,user,[a],false),null);
 assert.equal(pref(store,user,[a],true),a.companyId);
 assert.equal(pref(store,user,[b,a],true),a.companyId);
 assert.equal(pref(store,id(6),[b,a],true),null);
 assert.equal(pref(store,user,[b],false),null);
 assert.equal(pref(store,user,[b,a],true),a.companyId);
 assert.equal(pref(store,user,[b],true),null);
 assert.equal(pref(store,user,[b],true),null);
 assert.equal(pref(store,user,[b],true,b.companyId),b.companyId);
 assert.equal(pref(store,user,[{...b,conversationId:id(33)}],true),null);
});
test('ambiguous, revoked, absent, unreadable and non-client destinations never open a chat',()=>{
 const store=memory(),pref=patientCompanyPreference;
 assert.equal(pref(store,user,[a,b],true),null);
 assert.equal(pref(store,user,[b],true),null);
 assert.equal(pref(store,user,[{...a,state:'revoked'}],true,a.companyId),null);
 assert.equal(pref(store,user,[{...a,role:'manager'}],true),null);
 assert.equal(pref(store,user,[b],true,a.companyId),null);
 assert.equal(pref({...store,read:()=>{throw Error()}},user,[a],true),null);
});

test('the Conversations action uses precisely the validated target or returns to Companies',()=>{
 const directory={stage:'ready',busy:false,directoryLoaded:true,patientDefault:a.companyId,members:[a,b]};
 const opened:string[]=[];
 const host={snapshot:()=>directory,selectPatient:(co:string)=>{opened.push(co);return true;}};
 assert.equal(openPatientDefault(host),'conversations');assert.deepEqual(opened,[a.companyId]);
 assert.equal(openPatientDefault({...host,selectPatient:()=>false}),'companies');
 directory.busy=true;assert.equal(openPatientDefault(host),'companies');assert.equal(opened.length,1);
});
