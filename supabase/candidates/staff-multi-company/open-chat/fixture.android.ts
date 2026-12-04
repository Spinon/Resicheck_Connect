import {fetch as localFetch} from 'expo/fetch';
import {createMembershipHost} from '../../../../apps/mobile/src/membership-host.ts';
import {createMembershipRecentBridge} from '../../../../apps/mobile/src/membership-recent-bridge.ts';
import {createConversationCache} from '../../../../apps/mobile/src/conversation-cache.ts';
import {createTextSessionChannel} from '../../../../packages/chat-client/src/text-session-channel.ts';

const origin='https://connectappqaloopback.supabase.co';
const user='10000000-0000-4000-8000-000000000002';
const north={userId:user,companyId:'30000000-0000-4000-8000-000000000001',conversationId:'40000000-0000-4000-8000-000000000001'};
const schedule=(fn,ms)=>{const timer=setTimeout(fn,ms);return ()=>clearTimeout(timer);};
const fixed=value=>({snapshot:()=>value,subscribe:()=>()=>{}});
let lease,cache;
export async function prepare(){
 const channel=createTextSessionChannel({projectUrl:origin,publishableKey:'sb_publishable_fixture',schedule,now:Date.now,timeoutMs:5000,
  fetch:async(url,init)=>{
   if(!url.startsWith(origin+'/'))throw Error('Unexpected fixture path');
   const res=await localFetch('http://127.0.0.1:56487'+url.slice(origin.length),init);
   return {status:res.status,headers:res.headers,body:res.body,url,redirected:false};
  }});
 const session=await channel.bindSession({userId:user,sessionKey:'fixture',accessToken:'synthetic',expiresAt:Date.now()+3600000});
 if(!session.ok)throw Error('Synthetic session unavailable');
 lease=session.value;
 let stored=null;
 cache=createConversationCache({read:async()=>stored,write:async v=>{stored=v;}});
 await cache.bind(user);
}
export function createConnectedCompanyRegistry({staffCompanies}){
 const observers=new Set<()=>void>();
 let state={status:'authenticated',userId:user,companyId:null,companyLoading:false};
 const auth={resume(){},recoverExpiredSession:async()=>false,canRestore:()=>false,snapshot:()=>state,currentLease:()=>lease,
  subscribe:f=>{observers.add(f);return ()=>observers.delete(f);},signOut:async()=>{},
  selectCompany:async companyId=>{state={...state,companyId};for(const f of observers)f();return true;}};
 const gate={...fixed({ready:true}),matches:l=>l===lease};
 const members=createMembershipHost({auth,gate,schedule,staffCompanies,recentInbox:true,timeoutMs:5000});
 const recent=createMembershipRecentBridge({auth,gate,members,cache,schedule,createId:()=>'70000000-0000-4000-8000-000000000001',timeoutMs:5000,
  conversationAccess:{now:()=>Math.floor(performance.now()),detectNewMessages:true,intervalMs:10000,timeoutMs:5000}});
 // Observe only synthetic state, and only changes. Draft text never leaves the UI.
 let lastNorth,previous='';
 const timer=setInterval(async()=>{
  const view=recent.snapshot(),m=members.snapshot();
  if(view.host && m.context?.companyId===north.companyId)lastNorth=view.host;
  if(!lastNorth)return;
  const s={cached:!!(await cache.page(north)),draft:!!lastNorth.snapshot().draft,history:lastNorth.history.snapshot().messages.length,
   context:!!m.context,host:!!view.host,heading:!!view.heading,inbox:m.inbox.length,
   loneSouth:m.members.filter(x=>x.role==='staff'&&x.state==='active').map(x=>x.name).join()==='Oficina Sul'};
  if(JSON.stringify(s)!==previous){previous=JSON.stringify(s);console.log('STAFF_REVOKE_STATE '+previous);}
 },300);
 return {auth,gate,members,recent,cache,textSendEnabled:true,registry:fixed({}),patientEntry:fixed({stage:'ready'}),registration:fixed({stage:'ready',busy:false}),
  restoreSession:async()=>true,suspend(){recent.suspend();members.suspend();},resume(){members.resume();recent.resume();},
  dispose(){clearInterval(timer);recent.dispose();members.dispose();}};
}
