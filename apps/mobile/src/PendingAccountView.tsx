import React,{useState} from 'react';
import {Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {ReturnConfirmationSetting} from './ReturnConfirmationSetting.tsx';
import type {ConfirmationStore} from './return-confirmation.ts';

type Page='registration'|'settings'|'links';
export function PendingAccountView({user,store,signOut,children}:{user:string;store:ConfirmationStore;signOut:()=>void;children:React.ReactNode}){
  const [page,setPage]=useState<Page>('registration');
  const tabs=[['registration','Meu cadastro'],['settings','Configurações'],['links','Vínculos']] as const;
  return <View style={styles.page}>
    <View style={styles.nav}>{tabs.map(([key,label])=><Pressable key={key} accessibilityRole="button"
      accessibilityLabel={label} accessibilityState={{selected:page===key}} onPress={()=>setPage(key)} style={styles.button}>
      <Text style={styles.label}>{label}</Text></Pressable>)}</View>
    {page==='registration'?children:<ScrollView contentContainerStyle={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>{page==='settings'?'Configurações da conta':'Vincular-se a uma empresa'}</Text>
      {page==='settings'?<ReturnConfirmationSetting user={user} store={store}/>:<>
        <Text>Para aceitar um convite, seu cadastro pessoal precisa estar aprovado. Em Meu cadastro, confira o andamento, complete os dados solicitados e use Atualizar andamento para consultar a decisão.</Text>
        <Text>Depois da aprovação, abra Empresas e toque em Tenho um convite ou abra o link enviado pela empresa. Desistir de cadastrar uma empresa não cancela seu cadastro pessoal.</Text>
      </>}
      <Pressable accessibilityRole="button" onPress={()=>setPage('registration')} style={styles.button}><Text style={styles.label}>Voltar ao meu cadastro</Text></Pressable>
      <Pressable accessibilityRole="button" onPress={signOut} style={styles.button}><Text style={styles.label}>Sair da conta</Text></Pressable>
    </ScrollView>}
  </View>;
}
const styles=StyleSheet.create({
  page:{flex:1,minHeight:0},nav:{flexDirection:'row',flexWrap:'wrap',paddingHorizontal:8,gap:4},
  button:{paddingHorizontal:12,minHeight:44,justifyContent:'center'},label:{color:'#185C45',fontWeight:'600'},
  panel:{padding:18,gap:16},title:{fontSize:22,fontWeight:'700',color:'#18372C'},
});
