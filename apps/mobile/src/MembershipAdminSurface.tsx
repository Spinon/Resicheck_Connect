import React,{useState,useSyncExternalStore}from'react';import{View,Text,TextInput,Pressable}from'react-native';import{MembershipAdminView,AdminPanelButton}from'./MembershipAdminView.tsx';import{ConnectIcon}from'./ConnectIcon.tsx';import{closedMembershipAdminEntry,type MembershipAdminEntry}from'./membership-admin-entry.ts';
const noop=()=>()=>{},snapshot=()=>closedMembershipAdminEntry;
export function useMembershipAdminEntry(entry:MembershipAdminEntry|null|undefined){return useSyncExternalStore(entry?.subscribe??noop,entry?.snapshot??snapshot,entry?.snapshot??snapshot);}
export function MembershipAdminSurface({entry}:{entry:MembershipAdminEntry}){const v=useMembershipAdminEntry(entry);const [reference,setReference]=useState('');
 if(!v.open)return null;return <View style={{flex:1,backgroundColor:'#F5F9F6'}}><Pressable accessibilityRole="button" accessibilityLabel="Voltar à minha conta" onPress={()=>entry.leave()} style={{padding:16,minHeight:48,flexDirection:'row',gap:8,alignItems:'center'}}><ConnectIcon name="back"/><Text>Minha conta</Text></Pressable>{v.notice&&<Text accessibilityLiveRegion="polite" style={{padding:12,color:'#704B17'}}>{v.notice}</Text>}{v.host?<MembershipAdminView host={v.host}/>:<View style={{padding:20,gap:12}}>
 <Text accessibilityRole="header">Administrar vínculos</Text>
 <Text>Referência da empresa</Text>
 <TextInput accessibilityLabel="Referência da empresa" value={reference} onChangeText={setReference}
   autoCapitalize="none" autoCorrect={false} editable={!v.checking} style={{minHeight:48,borderWidth:1,paddingHorizontal:12}}/>
 <AdminPanelButton label="Abrir empresa pela referência" icon="company" disabled={v.checking||!reference}
   press={()=>entry.open(reference.trim().toLowerCase())}/>
 {!reference&&<AdminPanelButton label="Listar empresas" icon="team" disabled={v.checking} press={()=>entry.open()}/>}
 </View>}</View>;}
