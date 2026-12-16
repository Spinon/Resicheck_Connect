import {IdentityBadge} from './IdentityBadge.tsx';
import React,{useEffect,useRef,useState} from 'react';
import {BackHandler,KeyboardAvoidingView,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import type {createMembershipHost} from './membership-host.ts';
import type {Person,Direct,TeamQuery} from '../../../packages/chat-client/src/team-direct.ts';
import {ConversationIdentity} from './ConversationIdentity.tsx';
type Host=ReturnType<typeof createMembershipHost>;
type Context={host:Host;company:string;title:string};
export function TeamChat(props:Context&{onClose:()=>void}){
 React.useLayoutEffect(()=>props.host.bindTeamArea(props.company),[props.host,props.company]);
 const [peer,select]=useState<Person|null>(null);
 const back=()=>peer?select(null):props.onClose();
 useEffect(()=>{
   if(Platform.OS!=='android')return;
   const sub=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true;});
   return ()=>sub.remove();
 },[peer,props.onClose]);
 return <KeyboardAvoidingView behavior={Platform.OS==='web'?'height':'padding'} style={s.panel}>
    <View style={s.bar}><Action label="Voltar" onPress={back}/>
     <View style={s.grow}><Text style={s.name} numberOfLines={1} accessibilityRole="header">{peer?.name??'Conversa interna'}</Text>
      <Text style={s.sub} numberOfLines={1} accessibilityLabel={props.title}>{props.title}</Text></View>
    </View>
    <Body key={peer?.id??'people'} {...props} peer={peer} select={select}/>
   </KeyboardAvoidingView>;
}
function Action({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
   style={({pressed})=>[s.action,(disabled||pressed)&&s.dim]}><Text style={s.link}>{label}</Text></Pressable>;
}
function Body({host,company,peer,select}:Context&{peer:Person|null;select:(p:Person)=>void}){
 const [people,setPeople]=useState<Person[]>([]),[messages,setMessages]=useState<Direct[]>([]);
 const [draft,write]=useState(''),[busy,setBusy]=useState(true),[error,fail]=useState(false);
 const [older,setOlder]=useState(false),[more,setMore]=useState(false);
 const pending=useRef<AbortController|null>(null),poll=useRef<AbortController|null>(null),cursor=useRef<string|undefined>(undefined);
 const intent=useRef<{body:string;client:string}|null>(null),list=useRef<ScrollView>(null);
 async function load(mode:'current'|'more'|'send'|'poll'='current'){
   // A background refresh cannot swallow an explicit send or history request.
   if(pending.current){
     if(mode==='poll'||pending.current!==poll.current)return;
     pending.current.abort();
   }
   const task=new AbortController();pending.current=task;poll.current=mode==='poll'?task:null;
   if(mode!=='poll')setBusy(true);
   const position=mode==='more'?cursor.current:undefined;
   try{
     let query:TeamQuery=peer?{action:'read',company,peer:peer.id,cursor:position}:{action:'people',company,cursor:position};
     if(peer&&mode==='send'){
       const body=draft.trim();
       if(!body)return;
       const client=intent.current?.body===body?intent.current.client:host.teamMessageId();
       if(!client)throw Error();
       intent.current={client,body};
       query={action:'send',peer:peer.id,company,client,body};
     }
     const response=await host.team(query,task.signal);
     if(task.signal.aborted)return;
     if(!response||response.type==='authors')throw Error();
     if(response.type==='people'){
       const items=response.people;
       setPeople(old=>position?[...old,...items]:items);
       cursor.current=items[items.length-1]?.id;setMore(items.length===40);
     }else{
       if(mode==='send'){intent.current=null;write('');}
       const items=response.messages;
       if(mode==='more'&&!items.length){setMore(false);return;}
       setMessages(items);setOlder(!!position);
       cursor.current=items[0]?.seq;setMore(items.length===6);
     }
     fail(false);
   }catch{
     if(!task.signal.aborted){setMessages([]);setPeople([]);setMore(false);fail(true);}
   }finally{if(!task.signal.aborted){pending.current=null;setBusy(false);}}
 }
 useEffect(()=>{void load();return ()=>{pending.current?.abort();pending.current=null;};},[]);
 useEffect(()=>{
   if(!peer||older||error)return;
   const timer=setInterval(()=>void load('poll'),6000);
   return ()=>clearInterval(timer);
 },[peer,older,error]);
 if(error)return <View style={s.pad}><Text accessibilityLiveRegion="polite">{intent.current?'Envio não confirmado. Confira a conversa antes de tentar de novo.':'Conversa indisponível. Confira seu vínculo com a empresa.'}</Text>
 <Action label="Atualizar" onPress={()=>void load()} disabled={busy}/></View>;
 if(!peer)return <ScrollView contentContainerStyle={s.pad}>
  <Text style={s.sub}>Somente você e a pessoa escolhida podem ler as mensagens.</Text>
  {people.map(person=><Pressable key={person.id} accessibilityRole="button" onPress={()=>select(person)} style={s.person}>
    <ConversationIdentity kind="person" name={person.name} size={44}/>
    <View style={s.grow}><Text style={s.name}>{person.name}</Text>{person.verified&&<IdentityBadge/>}<Text style={s.sub}>{person.manager?'Gestor':'Funcionário'}</Text></View>
  </Pressable>)}
  {!people.length&&<Text>{busy?'Carregando equipe…':'Nenhum colega disponível.'}</Text>}
  {more&&<Action label="Mais colegas" disabled={busy} onPress={()=>void load('more')}/>}
 </ScrollView>;
 return <>
  <ScrollView ref={list} style={s.grow} contentContainerStyle={s.pad} onContentSizeChange={()=>{if(!older)list.current?.scrollToEnd({animated:false});}}>
   {more&&<Action label="Mensagens anteriores" disabled={busy} onPress={()=>void load('more')}/>}
   {!messages.length&&<Text style={s.sub}>{busy?'Carregando conversa…':'Inicie a conversa com '+peer.name+'.'}</Text>}
   {messages.map(m=><View key={m.seq} style={[s.bubble,m.mine&&s.sent]}>
    <Text style={s.text} selectable>{m.body}</Text>
    <Text style={s.sub}>{m.mine?'Você':peer.name} · {new Date(m.at).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</Text>
   </View>)}
  </ScrollView>
  <Action label={older?'Voltar às recentes':'Atualizar conversa'} disabled={busy} onPress={()=>void load()}/>
  {!older&&<View style={s.bar}><TextInput multiline editable={!busy} maxLength={2000} value={draft} onChangeText={write}
   accessibilityLabel="Mensagem interna" placeholder="Mensagem interna" style={s.field}/>
   <Action label="Enviar" disabled={!draft.trim()||busy} onPress={()=>void load('send')}/></View>}
 </>;
}
const s=StyleSheet.create({
 panel:{flex:1,backgroundColor:'#f4f8f6'},
 bar:{flexDirection:'row',alignItems:'center',padding:12,gap:10,backgroundColor:'white'},
 person:{flexDirection:'row',alignItems:'center',paddingVertical:10,gap:12,borderBottomWidth:1,borderColor:'#dce9e3'},
 grow:{flex:1,minWidth:0},pad:{padding:16,gap:12},name:{fontWeight:'700',color:'#183830',fontSize:17},
 action:{paddingHorizontal:16,minHeight:46,alignItems:'center',justifyContent:'center',backgroundColor:'#e7f4ef'},
 link:{color:'#006348',fontSize:16,fontWeight:'700'},dim:{opacity:.55},
 sub:{color:'#465e57',fontSize:13},text:{color:'#15362e',fontSize:16},
 bubble:{alignSelf:'flex-start',backgroundColor:'white',maxWidth:'90%',padding:12,gap:4,borderRadius:14},
 sent:{alignSelf:'flex-end',backgroundColor:'#d8f4e6'},
 field:{flex:1,padding:12,fontSize:16,minHeight:46,maxHeight:120,borderRadius:14,backgroundColor:'#edf4f1',color:'#15362e'}
});
