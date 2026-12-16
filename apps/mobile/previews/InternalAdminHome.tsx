import React,{useState} from 'react';
import {Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {ConnectIcon,type ConnectIconName} from '../src/ConnectIcon.tsx';
import {MenuBack,MenuBrand,MenuDestination,menuColors as c,useWideMenu} from '../src/MenuNavigation.tsx';
import {MembershipAdminSurface,useMembershipAdminEntry} from '../src/MembershipAdminSurface.tsx';
import type {MembershipAdminEntry} from '../src/membership-admin-entry.ts';
import {ModerationPanel,type ModerationPort,type Target} from './ModerationPanel.tsx';

export type AdminSection='directory'|'pending'|'operations';
const sections=[
 {id:'directory',label:'Busca',icon:'search'},{id:'pending',label:'Pendências',icon:'clock'},{id:'operations',label:'Gestão',icon:'team'}
] as const;
type Props={deletion?:React.ReactNode;
 membership?:MembershipAdminEntry;moderation?:ModerationPort;targets?:Target[];kinds?:Target['kind'][];createId:()=>string;
 feedback?:{unread:number;open:()=>void};directory?:React.ReactNode;pending?:React.ReactNode;standalone?:boolean;
 section?:AdminSection;onSection?:(section:AdminSection)=>void;onExit?:()=>void; exitLabel?:string;
};
export function InternalAdminHome({deletion,membership,moderation,targets=[],kinds,createId,feedback,pending,directory,standalone,section,onSection,onExit,exitLabel="Voltar à minha conta"}:Props){
 const membershipState=useMembershipAdminEntry(membership);
 const [open,setOpen]=useState(false);
 const wide=useWideMenu(), rail=Boolean(wide&&standalone);
 if(membership&&membershipState.open)return <MembershipAdminSurface entry={membership}/>;
 if(open&&moderation)return <View style={s.body}><MenuBack label="Voltar à administração" onPress={()=>setOpen(false)}/><ModerationPanel enabled targets={targets} kinds={kinds} port={moderation} createId={createId}/></View>;
 const available=sections.filter(x=>x.id==='directory'?directory:x.id==='pending'?pending:membershipState.available||feedback||moderation||deletion);
 const active=available.find(x=>x.id===section)??available[0];
 if(!active)return null;
 const tabs=<View accessibilityRole="tablist" style={rail?s.railTabs:s.tabs}>{available.map(tab=>
   <MenuDestination key={tab.id} label={tab.label} icon={tab.icon} selected={active.id===tab.id} rail={rail} onPress={()=>onSection?.(tab.id)}/>)}</View>;
 return <View style={[s.body,rail&&s.split]}>
   {rail&&<View style={s.rail}><MenuBrand/><Text style={s.railHeading}>Administração</Text>{tabs}
     {onExit&&<View style={s.railExit}><MenuBack label={exitLabel} inverse onPress={onExit}/></View>}</View>}
   <View style={s.main}><View style={[s.header,wide&&s.wideHeader]}>
     {!rail&&onExit&&<MenuBack label={exitLabel} onPress={onExit}/>}
     <Text style={s.context}>Administração</Text><Text accessibilityRole="header" style={s.title}>{active.label}</Text>
     {!rail&&tabs}
   </View>
   {active.id==='directory'?directory:active.id==='pending'?pending:
    <ScrollView contentContainerStyle={[s.content,wide&&s.wideContent]}>
     {membership&&membershipState.available&&<MenuRow label="Administrar vínculos" icon="team" open={()=>membership.begin()}/>}
     {feedback&&<MenuRow label="Feedback recebido" count={feedback.unread} icon="chat" open={feedback.open}/>}
     {moderation&&<MenuRow label="Moderar conta ou empresa" icon="user" open={()=>setOpen(true)}/>}
     {deletion}
    </ScrollView>}
   </View>
 </View>;
}
function MenuRow({label,icon,count,open}:{label:string;icon:ConnectIconName;count?:number;open:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityLabel={count===undefined?label:label+' · Não lidos: '+count}
   onPress={open} style={({pressed})=>[s.row,pressed&&{backgroundColor:c.tint}]}>
   <ConnectIcon name={icon} size={22} color={c.accent}/><Text style={s.label}>{label}</Text>
   {count!==undefined&&<Text style={s.count}>{count} não lidos</Text>}<ConnectIcon name="arrow" size={18} color={c.muted}/>
 </Pressable>;
}
const s=StyleSheet.create({
 body:{flex:1,minHeight:0,backgroundColor:c.canvas},split:{flexDirection:'row'},rail:{width:235,backgroundColor:c.forest,paddingHorizontal:18,paddingVertical:28},
 railHeading:{fontSize:13,color:'#BDCDC2',fontWeight:'600',marginTop:48,marginBottom:10},railTabs:{gap:5},railExit:{marginTop:'auto',borderTopWidth:1,borderColor:'#527064',paddingTop:10},main:{flex:1,minWidth:0,minHeight:0},
 header:{paddingHorizontal:18,paddingTop:6,gap:5,borderBottomWidth:1,borderBottomColor:c.line},wideHeader:{paddingHorizontal:38,paddingTop:22},
 context:{fontSize:14,color:c.muted,fontWeight:'600'},title:{fontSize:32,lineHeight:40,fontWeight:'700',color:c.ink,letterSpacing:-1,marginBottom:8},tabs:{flexDirection:'row',flexWrap:'wrap',gap:8},
 content:{paddingHorizontal:18,paddingTop:12,maxWidth:850,width:'100%'},wideContent:{paddingHorizontal:38},
 row:{minHeight:62,paddingVertical:12,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:1,borderBottomColor:c.line},
 label:{flex:1,fontSize:17,fontWeight:'600',color:c.ink},count:{fontSize:14,color:c.muted,flexShrink:1},
});
