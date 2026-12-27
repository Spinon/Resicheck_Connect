import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingRegistrationPresentation as project,PENDING_REGISTRATION_CAPABILITIES as capabilities} from '../src/pending-registration-presentation.ts';
import type {RegistrationScreenProps} from '../src/RegistrationScreens.tsx';
import {createRegistrationHost} from '../src/registration-host.ts';
import type {AuthView} from '../../../packages/session/src/auth-controller.ts';
import type {OnboardingLease} from '../src/onboarding-adapter.ts';

const signal=()=>new AbortController().signal;
const forbidden=['onResubmitProfile','onResubmitCompany','onWithdrawProfile','onWithdrawCompany','onChooseCompanyCorrection','onChooseCompanyWithdrawal','selectedCompany','selectedCompanyRequestId'];
function binding(stage:RegistrationScreenProps['stage']='status'){
 const calls:string[]=[];const action=(name:string)=>async()=>{calls.push(name);};
 const source:RegistrationScreenProps={scopeKey:'synthetic-local-scope',stage,profile:{kind:'profile',name:'Pessoa fictícia',state:'pending',identity:'unconfirmed',chatAllowed:false},company:null,companies:[],
  onStage:s=>{calls.push(s);},onSignIn:action('login'),onSignUp:action('signup'),onProfile:action('profile'),onCompany:action('company'),onRefresh:action('refresh'),onSignOut:()=>{calls.push('logout');},
  onMoreCompanies:action('more'),hasMoreCompanies:true,onRestartSignup:()=>{calls.push('restart');},
  onResubmitProfile:action('resubmit-profile'),onResubmitCompany:action('resubmit-company'),onWithdrawProfile:action('withdraw-profile'),onWithdrawCompany:action('withdraw-company'),onChooseCompanyCorrection:()=>{calls.push('select-correction');},onChooseCompanyWithdrawal:()=>{calls.push('select-withdrawal');},selectedCompanyRequestId:'synthetic-selection',selectedCompany:null};
 return{source,calls};
}
test('pending, rejected and approved status projections omit every unsupported capability',()=>{
 for(const state of ['pending','rejected','approved'] as const){const f=binding();f.source.profile={kind:'profile',name:'Pessoa fictícia',state,identity:'unconfirmed',chatAllowed:false};const view=project(f.source);
  assert.equal(view.stage,'status');assert.equal(view.profile?.kind==='profile'&&view.profile.state,state);for(const key of forbidden)assert(!Object.hasOwn(view,key),key);
  for(const stage of ['profile-correction','company-correction','withdraw-profile','withdraw-company'] as const)view.onStage(stage);assert.deepEqual(f.calls,[]);
 }
 assert(Object.isFrozen(capabilities));assert.equal(capabilities.correction,false);assert.equal(capabilities.withdrawal,false);assert.equal(capabilities.businessAccess,false);
});
test('unsupported current stages recover as status without dispatching mutations',async()=>{
 for(const stage of ['profile-correction','company-correction','withdraw-profile','withdraw-company'] as const){const f=binding(stage),view=project(f.source);assert.equal(view.stage,'status');
  await assert.rejects(view.onProfile({name:'Pessoa',cpf:'01234567890'},signal()),{message:'Registration unavailable'});
  await assert.rejects(view.onCompany({name:'Empresa',cnpj:'12ABC34501DE35',address:'',phone:''},signal()));
  await view.onRefresh(signal());view.onSignOut();assert.deepEqual(f.calls,['refresh','logout']);
 }
});
test('normal actions, pagination and captured handler identity remain available',async()=>{
 const f=binding(),view=project(f.source);f.source.onRefresh=async()=>{throw Error('Rebound handler must not run');};
 await view.onRefresh(signal());await view.onMoreCompanies!(signal());view.onStage('company');view.onSignOut();assert.deepEqual(f.calls,['refresh','more','company','logout']);
 for(const stage of ['login','signup','profile','company'] as const){const x=binding(stage),v=project(x.source);
  if(stage==='login')await v.onSignIn({email:'person@example.invalid',password:'synthetic'},signal());
  if(stage==='signup'){await v.onSignUp({email:'person@example.invalid',password:'synthetic'},signal());v.onRestartSignup!();}
  if(stage==='profile')await v.onProfile({name:'Pessoa',cpf:'01234567890'},signal());
  if(stage==='company')await v.onCompany({name:'Empresa',cnpj:'12ABC34501DE35',address:'',phone:''},signal());
  assert.equal(x.calls[0],stage);
 }
 const empty=binding();delete empty.source.onMoreCompanies;assert.equal(project(empty.source).hasMoreCompanies,false);
});
test('real host fences remain intact across logout and another account',async()=>{
 const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';let user=a,writes=0,closed=false;
 let state:AuthView={status:'authenticated',userId:user,companyId:null,companyLoading:false,error:null};const listeners=new Set<()=>void>();
 const makeLease=():OnboardingLease=>({userId:user,sessionKey:'synthetic-'+user,close:()=>{closed=true;},onboarding:async command=>{
  if(command.name==='my_profile_registration')return{data:{registration_state:'not_started'},error:null};
  if(command.name==='my_profile_registration_request')return{data:{request_id:null,registration_state:'not_started'},error:null};
  if(command.name==='my_company_registration_page')return{data:{request_ids:[],has_more:false,next_cursor:null},error:null};
  writes++;return{data:null,error:{code:'P0001'}};
 }});
 let lease:OnboardingLease|null=makeLease();const emit=()=>{for(const f of listeners)f();};
 const auth={snapshot:()=>state,currentLease:()=>lease,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},signIn:async()=>false,signOut:async()=>{lease=null;state={...state,status:'signed-out',userId:null};emit();}};
 const host=createRegistrationHost({auth,signUp:async()=>({status:'submitted'}),createRequestId:()=> '10000000-0000-4000-8000-000000000001',schedule:()=>()=>{},timeoutMs:1000});
 const settle=async()=>{for(let i=0;i<100&&host.snapshot().busy;i++)await Promise.resolve();assert(!host.snapshot().busy);};
 try{await settle();const old=project(host.bind());old.onSignOut();assert(closed);user=b;lease=makeLease();state={...state,status:'authenticated',userId:b};emit();await settle();const before=host.snapshot();
  old.onStage('company');old.onSignOut();await assert.rejects(old.onProfile({name:'Pessoa fictícia',cpf:'01234567890'},signal()));await assert.rejects(old.onRefresh(signal()));
  assert.equal(host.snapshot(),before);assert.equal(state.userId,b);assert.equal(writes,0);assert.equal(project(host.bind()).stage,'profile');
 }finally{host.dispose();}
});
