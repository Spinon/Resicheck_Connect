import {ReleaseNotesScreen} from './ReleaseNotesView.tsx';
import {SettingsRow} from './ConnectedSettingsView.tsx';
import {ConnectVersionFooter} from './ConnectBuildInfo.tsx';
import React,{useEffect,useState} from 'react';
import {BackHandler,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {ReturnConfirmationSetting} from './ReturnConfirmationSetting.tsx';
import {ConnectIcon} from './ConnectIcon.tsx';
import {MenuBack,MenuBrand,MenuDestination,menuColors as c,useWideMenu} from './MenuNavigation.tsx';
import type {ConfirmationStore} from './return-confirmation.ts';

type Page='registration'|'settings'|'changes'|'links';
const pages=[
 {id:'registration',label:'Meu cadastro',icon:'user'},{id:'links',label:'Vínculos',icon:'company'},{id:'settings',label:'Configurações',icon:'file'}
] as const;
export function PendingAccountView({user,store,signOut,children,onPlatformAdmin}:{user:string;store:ConfirmationStore;signOut:()=>void;children:React.ReactNode;onPlatformAdmin?:()=>void}){
 const [page,setPage]=useState<Page>('registration'),wide=useWideMenu();
 useEffect(()=>{
   if(page==='registration')return;
   const back=BackHandler.addEventListener('hardwareBackPress',()=>{setPage(page==='changes'?'settings':'registration');return true;});
   return ()=>back.remove();
 },[page]);
 const tabs=<View accessibilityRole="tablist" style={wide?s.sideTabs:s.tabs}>{pages.map(item=>
   <MenuDestination key={item.id} label={item.label} icon={item.icon} rail={wide} selected={(page==='changes'?'settings':page)===item.id} onPress={()=>setPage(item.id)}/>)}</View>;
 const admin=onPlatformAdmin&&<Pressable accessibilityRole="button" accessibilityLabel="Administração" onPress={onPlatformAdmin} style={({pressed})=>[s.admin,pressed&&{opacity:.8}]}>
   <ConnectIcon name="team" size={19} color={wide?c.railText:c.accent}/><Text style={[s.adminText,wide&&{color:c.railText}]}>Administração</Text><ConnectIcon name="arrow" size={17} color={wide?c.railText:c.accent}/>
 </Pressable>;
 return <View style={[s.page,wide&&s.split]}>
   {wide?<View style={s.rail}><MenuBrand/><Text style={s.railHeading}>Minha conta</Text>{tabs}{admin&&<View style={s.railAdmin}>{admin}</View>}</View>:
     <View style={s.mobileHeader}><Text accessibilityRole="header" style={s.mobileTitle}>Minha conta</Text>{admin}</View>}
   <View style={s.main}>{page==='registration'?children:page==='changes'?<ReleaseNotesScreen onBack={()=>setPage('settings')}/>:<ScrollView contentContainerStyle={[s.panel,wide&&s.widePanel]}>
     <Text accessibilityRole="header" style={s.title}>{page==='settings'?'Configurações da conta':'Vincular-se a uma empresa'}</Text>
     {page==='settings'?<>
       <ReturnConfirmationSetting user={user} store={store}/>
       <SettingsRow label="O que mudou" detail="Novidades por versão" icon="file" onPress={()=>setPage('changes')}/>
     </>:<>
       <View style={s.status}><ConnectIcon name="clock" size={17} color={c.amber}/><Text style={s.statusText}>Aprovação necessária</Text></View>
       <Text style={s.body}>O convite fica disponível após a aprovação do seu cadastro pessoal. Em Meu cadastro, confira os dados solicitados e use Atualizar andamento.</Text>
       <Text style={s.body}>Após a aprovação, abra Empresas e toque em Tenho um convite ou use o link da empresa. Desistir de cadastrar uma empresa preserva seu cadastro pessoal.</Text>
     </>}
     <MenuBack label="Voltar ao meu cadastro" onPress={()=>setPage('registration')}/>
     {page==='settings'&&<ConnectVersionFooter/>}
     <Pressable accessibilityRole="button" onPress={signOut} style={s.signOut}><Text style={s.logout}>Sair da conta</Text></Pressable>
   </ScrollView>}</View>
   {!wide&&tabs}
 </View>;
}
const s=StyleSheet.create({
 page:{flex:1,minHeight:0,backgroundColor:c.canvas},split:{flexDirection:'row'},rail:{width:235,paddingHorizontal:18,paddingVertical:28,backgroundColor:c.forest},
 railHeading:{fontSize:13,fontWeight:'600',marginTop:48,marginBottom:12,color:'#BDCDC2'},sideTabs:{gap:5},railAdmin:{marginTop:'auto',borderTopWidth:1,borderColor:'#527064',paddingTop:8},
 main:{flex:1,minWidth:0,minHeight:0},mobileHeader:{paddingHorizontal:14,paddingVertical:6,minHeight:52,flexWrap:'wrap',flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:c.paper,borderBottomWidth:1,borderColor:c.line},
 mobileTitle:{fontWeight:'700',fontSize:20,color:c.ink},admin:{minHeight:44,flexDirection:'row',alignItems:'center',gap:8},adminText:{fontSize:15,fontWeight:'700',color:c.accent},
 tabs:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-around',borderTopWidth:1,borderColor:c.line,backgroundColor:c.paper,paddingHorizontal:4},
 panel:{maxWidth:800,padding:20,gap:18},widePanel:{padding:38},title:{fontSize:29,lineHeight:36,letterSpacing:-.7,fontWeight:'700',color:c.ink},
 status:{flexDirection:'row',alignItems:'center',alignSelf:'flex-start',gap:7,backgroundColor:'#F6EBD9',borderRadius:6,paddingHorizontal:10,paddingVertical:6},
 statusText:{color:c.amber,fontWeight:'600',flexShrink:1},body:{fontSize:16,lineHeight:25,color:c.muted},signOut:{alignSelf:'flex-start',minHeight:44,justifyContent:'center'},logout:{fontWeight:'600',fontSize:15,color:'#89332A'},
});
