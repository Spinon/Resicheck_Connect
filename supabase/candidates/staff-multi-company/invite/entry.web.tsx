import React from 'react';
import {createRoot} from 'react-dom/client';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ConnectedWebJourney} from '../../../../apps/mobile/App.web.tsx';
import {createMembershipHost} from '../../../../apps/mobile/src/membership-host.ts';
import {createMembershipRecentBridge} from '../../../../apps/mobile/src/membership-recent-bridge.ts';
import {createConnectedNavigation} from '../../../../apps/mobile/src/connected-navigation.ts';
import {takeWebMembershipInvite} from '../../../../apps/mobile/src/membership-invite-links.ts';
import {createMembershipInviteBinding} from '../../../../apps/mobile/src/membership-invite-binding.ts';
import {createMembershipSecretLinkFetch} from '../../../../apps/mobile/src/membership-secret-link-http.ts';
import {createTextSessionChannel} from '../../../../packages/chat-client/src/text-session-channel.ts';

async function main(){
 const settings=await window.fixtureConfig();
 const user=settings.user;
 const schedule=(cb,ms)=>{const t=setTimeout(cb,ms);return ()=>clearTimeout(t)};
 // Each isolated browser context is bound to one synthetic actor. The driver
 // dispatches only fixture reads and the two normal invitation RPCs in PostgreSQL.
 const fetch=async(input,init)=>{
   const url=new URL(input);
   const data=url.pathname==='/auth/v1/user'?{id:user,role:'authenticated'}:
     await window.fixtureRead(url.pathname,Object.fromEntries(url.searchParams),init?.body?JSON.parse(init.body):{});
   return data?.fixtureRefused ? Response.json({code:'P0001'},{status:400}) : Response.json(data);
 };
 const channel=createTextSessionChannel({projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',
   publishableKey:'sb_publishable_synthetic',fetch:createMembershipSecretLinkFetch(fetch,'sb_publishable_synthetic',fetch,true),enableMembershipLinks:true,now:Date.now,schedule,timeoutMs:5000});
 const bound=await channel.bindSession({userId:user,sessionKey:'local',accessToken:'synthetic',expiresAt:Date.now()+3600000});
 if(!bound.ok)throw Error('Fixture session unavailable');
 const lease=bound.value, observers=new Set<()=>void>();
 let state={status:'authenticated',userId:user,companyId:null,companyLoading:false};
 const auth={snapshot:()=>state,currentLease:()=>lease,subscribe:f=>{observers.add(f);return ()=>observers.delete(f)},
   selectCompany:async companyId=>{state={...state,companyId};for(const f of observers)f();return true;}};
 const fixed=v=>({snapshot:()=>v,subscribe:()=>()=>{}});
 const gate={...fixed({ready:true}),matches:l=>l===lease};
 const members=createMembershipHost({auth,gate,schedule,recentInbox:true,staffCompanies:settings.plural?'directory-v1':undefined,timeoutMs:5000});

 const navigation=createConnectedNavigation(auth);
 const recent=createMembershipRecentBridge({auth,gate,members,createId:()=>crypto.randomUUID(),schedule,timeoutMs:5000});
 const app={auth,gate,members,recent,registration:fixed({stage:'ready',profile:{kind:'profile',name:settings.manager?'Gestor de Sul':'Atendente de Norte'}})};
 const invites=createMembershipInviteBinding({app,createId:()=>crypto.randomUUID(),now:Date.now,
   options:{protocol:'secret-v1',origin:location.origin,share:url=>window.holdFixtureLink(url)}});
 const incoming=takeWebMembershipInvite(window,location.origin);
 if(incoming)invites.openUrl(incoming);
 window.fixtureState=()=>({company:auth.snapshot().companyId,context:members.snapshot().context,
  inbox:members.snapshot().inboxCompany,route:navigation.snapshot().screen,stage:invites.snapshot().stage,
  names:members.snapshot().members.filter(m=>m.role==='staff'&&m.state==='active').map(m=>m.name)});
 createRoot(document.getElementById('root')).render(<SafeAreaProvider><ConnectedWebJourney experiencePreview app={{...app,invites}} navigation={navigation}/></SafeAreaProvider>);
}
void main();
