import React,{useState} from 'react';
import {Text,View} from 'react-native';
import {AdminPanelButton as Button} from '../src/MembershipAdminView.tsx';
import {MembershipAdminSurface,useMembershipAdminEntry} from '../src/MembershipAdminSurface.tsx';
import type {MembershipAdminEntry} from '../src/membership-admin-entry.ts';
import {ModerationPanel,type ModerationPort,type Target} from './ModerationPanel.tsx';

export function InternalAdminHome({membership,moderation,targets=[],kinds,createId,feedback}:{membership?:MembershipAdminEntry;moderation?:ModerationPort;targets?:Target[];kinds?:Target['kind'][];createId:()=>string;feedback?:{unread:number;open:()=>void}}){
 const membershipState=useMembershipAdminEntry(membership);
 const [open,setOpen]=useState(false);
 if(membership&&membershipState.open)return <MembershipAdminSurface entry={membership}/>;
 if(open&&moderation)return <ModerationPanel enabled targets={targets} kinds={kinds} port={moderation} createId={createId}/>;
 if(!moderation&&!membershipState.available&&!feedback)return null;
 return <View style={{padding:20,gap:16}}><Text accessibilityRole="header">Administração</Text>
   {membership&&membershipState.available&&<Button label="Administrar vínculos" icon="team" press={()=>membership.begin()}/>}
   {feedback&&<Button label={'Feedback recebido · Não lidos: '+feedback.unread} icon="search" press={feedback.open}/>}
   {moderation&&<Button label="Moderar conta ou empresa" icon="search" press={()=>setOpen(true)}/>}</View>;
}
