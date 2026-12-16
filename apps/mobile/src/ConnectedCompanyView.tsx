import {ownChatMembership} from './own-chat-membership.ts';
import {ConversationIdentity} from './ConversationIdentity.tsx';
import React from 'react';
import {Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import type {MemberCursor,OwnMembership} from '../../../packages/chat-client/src/membership-directory.ts';
import {ConnectIcon} from './ConnectIcon.tsx';
import {ConnectedAppBar} from './ConnectedSettingsView.tsx';
export function ConnectedCompanyView({members,memberCursor=null,patientDefault,onSetDefault,onBack,onChat,onInbox,onTeam,onInviteStaff,onInviteClient,onManageStaffInvites,onManageClientInvites}:{members:readonly OwnMembership[];memberCursor?:MemberCursor|null;patientDefault?:string|null;onSetDefault?:()=>boolean;onBack:()=>void;onChat:()=>void;onInbox:()=>void;onTeam:()=>void;onInviteStaff?:()=>void;onInviteClient?:()=>void;onManageStaffInvites?:()=>void;onManageClientInvites?:()=>void}){
 const [saveFailed,setSaveFailed]=React.useState(false);
 const first=members[0],live=members.filter(m=>m.state==='active');
 const staffHere=live.some(m=>m.companyId===first?.companyId&&m.role==='staff');
 const canOpenOwnChat=!!first&&!!ownChatMembership(members,first.companyId,memberCursor);
 const roles=[...new Set(live.map(m=>m.role==='manager'?'Gestor':m.role==='staff'?'Funcionário':'Cliente'))].join(' · ');
 return <View style={s.page}><ConnectedAppBar title="Empresa" onBack={onBack}/><ScrollView contentContainerStyle={s.content}>
  <View style={s.heading}><ConversationIdentity kind="company" name={first?.name??'Empresa'} size={56}/><View style={s.headingText}><Text accessibilityRole="header" numberOfLines={2} accessibilityLabel={first?.name} style={s.title}>{first?.name??'Empresa indisponível'}</Text>{!!roles&&<Text style={s.role}>{roles}</Text>}</View></View>
  {first&&<View style={s.info}><Text accessibilityRole="header" style={s.infoTitle}>Dados da empresa</Text><Text style={s.label}>Razão social</Text><Text style={s.body}>{first.legalName??first.name}</Text><Text style={s.label}>Endereço</Text><Text style={s.body}>{first.address||'Endereço não informado'}</Text><Text style={s.label}>Telefone</Text><Text style={s.body}>{first.phone||'Telefone não informado'}</Text></View>}
  {!!live.length&&<Text style={s.sectionTitle}>Seus espaços</Text>}
  {canOpenOwnChat&&<Action icon="chat" title="Meu chat" description="Converse com a equipe desta empresa" onPress={onChat}/>}
  {onSetDefault&&canOpenOwnChat&&(patientDefault===first?.companyId?
    <Text accessibilityLiveRegion="polite" style={s.role}>Empresa padrão para conversas</Text>:
    <Action icon="company" title="Definir como empresa padrão" description="Abrir esta empresa ao entrar em Conversas" onPress={()=>setSaveFailed(!onSetDefault())}/>)}
  {saveFailed&&<Text accessibilityRole="alert">Não foi possível salvar a empresa padrão.</Text>}
  {(staffHere||live.some(m=>m.role==='manager'))&&<Action icon="chat" title="Clientes" description="Atendimentos da sua empresa" onPress={onInbox}/>}
  {(staffHere||live.some(m=>m.role==='manager'))&&<Action icon="team" title="Equipe" description={live.some(m=>m.role==='manager')?'Conversas internas e gestão de vínculos':'Converse com colegas e gestores'} onPress={onTeam}/>}
  {onInviteStaff&&live.some(m=>m.role==='manager')&&<Action icon="team" title="Convidar funcionário" description="Crie um link secreto de entrada para a equipe" onPress={onInviteStaff}/>}
  {onInviteClient&&live.some(m=>m.role==='staff')&&<Action icon="user" title="Convidar cliente" description="Crie um link secreto para a própria conversa do cliente" onPress={onInviteClient}/>}
  {onManageStaffInvites&&live.some(m=>m.role==='manager')&&<Action icon="team" title="Convites de funcionários" description="Consulte prazos e revogue links emitidos" onPress={onManageStaffInvites}/>}
  {onManageClientInvites&&live.some(m=>m.role==='manager'||m.role==='staff')&&<Action icon="user" title="Convites de clientes" description="Consulte prazos e revogue links emitidos" onPress={onManageClientInvites}/>}
  {!live.length&&<Text style={s.body}>Este vínculo não está disponível. Atualize suas empresas para conferir o acesso.</Text>}
 </ScrollView></View>;
}
function Action({icon,title,description,onPress}:{icon:'chat'|'team'|'user'|'company';title:string;description:string;onPress:()=>void}){return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({pressed})=>[s.action,pressed&&{backgroundColor:'#EDF5EF'}]}><View style={s.actionIcon}><ConnectIcon name={icon} color="#185C45"/></View><View style={{flex:1,minWidth:0,gap:4}}><Text style={s.actionTitle}>{title}</Text><Text style={s.actionDescription}>{description}</Text></View><ConnectIcon name="arrow" color="#52675A" size={20}/></Pressable>;}
const s=StyleSheet.create({page:{flex:1,backgroundColor:'#FFFFFF'},content:{padding:20,gap:14,paddingBottom:28},heading:{backgroundColor:'#E1F6EE',marginHorizontal:-20,marginTop:-20,padding:22,flexDirection:'row',alignItems:'center',gap:14},headingText:{flex:1,minWidth:0,gap:7},avatar:{width:56,height:56,borderRadius:28,alignItems:'center',justifyContent:'center',backgroundColor:'#DFEEE3'},initial:{fontSize:25,fontWeight:'600',color:'#185C45'},title:{fontSize:24,lineHeight:32,fontWeight:'700',color:'#18372C'},role:{fontSize:14,lineHeight:22,color:'#52675A'},body:{fontSize:16,lineHeight:24,color:'#52675A'},info:{gap:4,paddingVertical:8,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#DCE6DF'},infoTitle:{fontSize:18,lineHeight:26,fontWeight:'600',color:'#18372C',marginBottom:6},label:{fontSize:13,lineHeight:20,color:'#52675A',fontWeight:'600',marginTop:8},sectionTitle:{fontSize:18,lineHeight:26,fontWeight:'600',color:'#18372C',marginTop:12,marginBottom:2},action:{minHeight:68,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#DCE6DF',backgroundColor:'#FFFFFF',flexDirection:'row',alignItems:'center',gap:14},actionIcon:{width:32,alignItems:'center'},actionTitle:{fontSize:17,lineHeight:25,fontWeight:'600',color:'#18372C'},actionDescription:{fontSize:14,lineHeight:21,color:'#52675A'}});
