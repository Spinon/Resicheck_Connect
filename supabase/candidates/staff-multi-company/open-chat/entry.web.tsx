import React from 'react';
import {createRoot} from 'react-dom/client';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ConnectedWebJourney} from '../../../../apps/mobile/App.web.tsx';
import {createMembershipHost} from '../../../../apps/mobile/src/membership-host.ts';
import {createMembershipRecentBridge} from '../../../../apps/mobile/src/membership-recent-bridge.ts';
import {createConnectedNavigation} from '../../../../apps/mobile/src/connected-navigation.ts';
import {createConversationCache} from '../../../../apps/mobile/src/conversation-cache.ts';
import {createTextSessionChannel} from '../../../../packages/chat-client/src/text-session-channel.ts';

async function main(){
 const user='10000000-0000-4000-8000-000000000002';
 const schedule=(cb,ms)=>{const t=setTimeout(cb,ms);return ()=>clearTimeout(t)};
 // Transport stays in the test process. The driver executes only the fixture's
 // fixed reads as the authenticated staff actor in the disposable database.
 const fetch=async(input,init)=>{
   const url=new URL(input);
   const data=url.pathname==='/auth/v1/user'?{id:user,role:'authenticated'}:
     await window.fixtureRead(url.pathname,Object.fromEntries(url.searchParams),init?.body?JSON.parse(init.body):{});
   return Response.json(data);
 };
 const channel=createTextSessionChannel({projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',
   publishableKey:'sb_publishable_synthetic',fetch,now:Date.now,schedule,timeoutMs:5000});
 const bound=await channel.bindSession({userId:user,sessionKey:'local',accessToken:'synthetic',expiresAt:Date.now()+3600000});
 if(!bound.ok)throw Error('Fixture session unavailable');
 const lease=bound.value, observers=new Set<()=>void>();
 let state={status:'authenticated',userId:user,companyId:null,companyLoading:false};
 const auth={snapshot:()=>state,currentLease:()=>lease,subscribe:f=>{observers.add(f);return ()=>observers.delete(f)},
   selectCompany:async companyId=>{state={...state,companyId};for(const f of observers)f();return true;}};
 const fixed=v=>({snapshot:()=>v,subscribe:()=>()=>{}});
 const gate={...fixed({ready:true}),matches:l=>l===lease};
 const members=createMembershipHost({auth,gate,schedule,recentInbox:true,staffCompanies:'directory-v1',timeoutMs:5000});
 const navigation=createConnectedNavigation(auth);
 let stored=null;
 const cache=createConversationCache({read:async()=>stored,write:async value=>{stored=value}});
 await cache.bind(user);
 const recent=createMembershipRecentBridge({auth,gate,members,cache,createId:()=>crypto.randomUUID(),schedule,timeoutMs:5000,
   conversationAccess:{now:()=>Math.floor(performance.now()),detectNewMessages:true,intervalMs:10000,timeoutMs:5000}});
 let lastHost=null;
 window.fixtureState=async()=>{
   const m=members.snapshot(),view=recent.snapshot();
   if(view.host)lastHost=view.host;
   return {route:view.route,context:m.context,heading:view.heading,inbox:m.inbox.length,
     host:!!view.host,draft:lastHost?.snapshot().draft??null,history:lastHost?.history.snapshot().messages.length??0,
     cachedNorth:!!(await cache.page({userId:user,companyId:'30000000-0000-4000-8000-000000000001',conversationId:'40000000-0000-4000-8000-000000000001'})),
     remaining:m.members.filter(x=>x.role==='staff'&&x.state==='active').map(x=>x.name)};
 };
 const app={auth,gate,members,recent,cache,textSendEnabled:true,registration:fixed({stage:'ready',profile:null})};
 createRoot(document.getElementById('root')).render(<SafeAreaProvider><ConnectedWebJourney experiencePreview app={app} navigation={navigation}/></SafeAreaProvider>);
}
void main();
