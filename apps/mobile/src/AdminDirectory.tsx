import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,BackHandler,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {type DirectoryField,type DirectoryKind,type MembershipAdminRpc,adminUuid} from '../../../packages/chat-client/src/membership-admin.ts';
import {ConnectIcon} from './ConnectIcon.tsx';
import {MenuBack,menuColors as c,useWideMenu} from './MenuNavigation.tsx';

const states={pending:'Pendente',approved:'Aprovado',rejected:'Rejeitado',not_started:'Sem solicitação cadastrada'};
type Hit={id:string;name:string;state:keyof typeof states;legalName?:string|null;emailConfirmed?:boolean};
type Result={items:Hit[];next:string|null};
type Query={kind:DirectoryKind;field:DirectoryField;text:string;after:string|null;id:string|null};
function parse(raw:unknown,query:Query):Result{
  const value=raw as Result|null;
  if(!value||!Array.isArray(value.items)||value.items.length>(query.id?1:20)||
    !(value.next===null||adminUuid(value.next)&&value.items.at(-1)?.id===value.next))throw Error();
  for(const row of value.items){
    if(!row||!adminUuid(row.id)||typeof row.name!=='string'||!Object.hasOwn(states,row.state)||
      (query.id&&(row.id!==query.id||(query.kind==='user'?typeof row.emailConfirmed!=='boolean':
        row.legalName!==null&&typeof row.legalName!=='string'))))throw Error();
  }
  return value;
}
export function AdminDirectory({rpc}:{rpc:MembershipAdminRpc}){
  const wide=useWideMenu();
  const [kind,setKind]=useState<DirectoryKind>('company'),[field,setField]=useState<DirectoryField>('name');
  const [text,setText]=useState(''),[query,setQuery]=useState<Query|null>(null);
  const [reply,setReply]=useState<{query:Query;rpc:MembershipAdminRpc;result:Result|null}|null>(null);
  const page=useRef<Query|null>(null);
  const returnToResults=useCallback(()=>{setReply(null);setQuery(page.current?{...page.current}:null);},[]);
  useEffect(()=>{
    if(!query?.id)return;
    const listener=BackHandler.addEventListener('hardwareBackPress',()=>{returnToResults();return true;});
    return ()=>listener.remove();
  },[query?.id,returnToResults]);
  const [active,setActive]=useState(AppState.currentState!=='background');
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{setActive(state==='active');setReply(null);});
    return ()=>sub.remove();
  },[]);
  useEffect(()=>{
    if(!query||!active)return;
    const signal=new AbortController();
    rpc({name:'admin_directory_lookup_v1',params:{p_kind:query.kind,p_field:query.field,p_query:query.text,p_after:query.after,p_id:query.id}},signal.signal)
      .then(r=>{if(r.error)throw Error();return parse(r.data,query);})
      .then(result=>{if(!signal.signal.aborted)setReply({query,rpc,result});})
      .catch(()=>{if(!signal.signal.aborted)setReply({query,rpc,result:null});});
    return ()=>signal.abort();
  },[rpc,query,active]);
  const current=active&&reply?.query===query&&reply?.rpc===rpc?reply:null;
  function clear(){setQuery(null);setReply(null);page.current=null;}
  function choose(k:DirectoryKind,f:DirectoryField){clear();setText('');setField(f);setKind(k);}
  const fieldLabel=field==='name'?(kind==='company'?'Nome ou razão social':'Nome do usuário'):field==='email'?'E-mail completo':'CNPJ completo';
  const term=text.trim();
  const valid=field==='name'?term.length>=2&&term.length<=160:field==='email'?/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(term):
    /^(?:[A-Z0-9]{12}\d{2}|[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-\d{2})$/i.test(term);
  const search=()=>{if(valid){setReply(null);setQuery({kind,field,text:term,after:null,id:null});}};
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.page,wide&&s.wide]}>
    {query?.id?<MenuBack label="Voltar aos resultados" onPress={returnToResults}/>:<>
      <Text accessibilityRole="header" style={s.subheading}>Buscar empresas e usuários</Text>
      <View style={s.segment}>{(['company','user'] as const).map(k=><Choice key={k} label={k==='company'?'Empresas':'Usuários'} selected={kind===k} onPress={()=>choose(k,'name')}/>)}</View>
      <View style={s.filter}><Text style={s.filterLabel}>Buscar por</Text>
        <Choice label="Nome" selected={field==='name'} compact onPress={()=>choose(kind,'name')}/>
        <Choice label={kind==='company'?'CNPJ':'E-mail'} selected={field!=='name'} compact onPress={()=>choose(kind,kind==='company'?'cnpj':'email')}/></View>
      <Text style={s.label}>{fieldLabel}</Text>
      <View style={s.searchLine}><View style={s.field}><ConnectIcon name="search" size={20} color={c.muted}/>
        <TextInput accessibilityLabel={fieldLabel} value={text} maxLength={254} autoCapitalize="none" autoCorrect={false}
          keyboardType={field==='email'?'email-address':'default'} placeholder={fieldLabel} placeholderTextColor={c.muted}
          returnKeyType="search" onSubmitEditing={search} style={s.input} onChangeText={v=>{clear();setText(v);}}/></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Buscar" accessibilityState={{disabled:!valid}} disabled={!valid} onPress={search}
          style={({pressed})=>[s.submit,!valid&&s.disabled,pressed&&{opacity:.85}]}><Text style={s.submitText}>Buscar</Text></Pressable></View>
    </>}
    {query&&(!current?<Text accessibilityLiveRegion="polite" style={s.message}>Buscando.</Text>:!current.result?<><Text style={s.message}>Busca indisponível. Confira seu acesso e tente novamente.</Text><Action label="Tentar novamente" onPress={()=>setQuery({...query})}/></>:
      !current.result.items.length?<Text style={s.message}>{query.id?'Registro indisponível.':'Nenhum resultado encontrado.'}</Text>:
      query.id?<View style={s.detail}><Text accessibilityRole="header" style={s.subheading}>{current.result.items[0].name}</Text>
        <Text style={s.message}>Cadastro: {states[current.result.items[0].state]}</Text>
        <Text style={s.message}>{kind==='company'?'Razão social: '+(current.result.items[0].legalName??'sem informação'):'E-mail: '+(current.result.items[0].emailConfirmed?'confirmado':'não confirmado')}</Text></View>:
      <View style={s.results}><Text accessibilityRole="header" style={s.subheading}>Resultados</Text>
        {current.result.items.map(row=><Pressable key={row.id} accessibilityRole="button" accessibilityLabel={row.name+' · '+states[row.state]}
           style={({pressed})=>[s.result,pressed&&{backgroundColor:c.tint}]} onPress={()=>{page.current=query;setQuery({...query,id:row.id,after:null});}}>
           <View style={s.resultText}><Text style={s.name}>{row.name}</Text><Text style={{color:row.state==='pending'?c.amber:c.muted}}>{states[row.state]}</Text></View>
           <ConnectIcon name="arrow" size={18} color={c.muted}/></Pressable>)}
        {current.result.next&&<Action label="Próxima página" onPress={()=>setQuery({...query,after:current.result!.next})}/>}
        {query.after&&<Action label="Primeira página" onPress={()=>setQuery({...query,after:null})}/>}</View>)}
  </ScrollView>;
}
function Choice({label,selected,onPress,compact=false}:{label:string;selected:boolean;onPress:()=>void;compact?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected}} onPress={onPress}
   style={({pressed})=>[s.choice,compact&&s.smallChoice,selected&&s.selected,pressed&&{opacity:.75}]}><Text style={[s.choiceText,selected&&s.chosenText]}>{label}</Text></Pressable>;
}
function Action({label,onPress}:{label:string;onPress:()=>void}){
 return <Pressable accessibilityRole="button" onPress={onPress} style={s.link}><Text style={s.chosenText}>{label}</Text></Pressable>;
}
const s=StyleSheet.create({
 page:{width:'100%',maxWidth:850,paddingHorizontal:18,paddingTop:22,paddingBottom:40,gap:12},wide:{paddingHorizontal:38,paddingTop:28},
 subheading:{fontSize:20,fontWeight:'700',color:c.ink,letterSpacing:-.45},segment:{alignSelf:'flex-start',flexDirection:'row',backgroundColor:'#EFF1EC',padding:3,borderRadius:9,flexWrap:'wrap'},
 choice:{minHeight:44,minWidth:85,paddingHorizontal:14,alignItems:'center',justifyContent:'center',borderRadius:6},smallChoice:{minWidth:54,paddingHorizontal:10},
 selected:{backgroundColor:'#D7E8D1'},choiceText:{color:c.muted,fontWeight:'500',fontSize:15},chosenText:{color:'#174F36',fontWeight:'700',fontSize:15},
 filter:{flexDirection:'row',alignItems:'center',gap:4,flexWrap:'wrap'},filterLabel:{fontSize:14,color:c.muted,marginRight:4},
 label:{color:c.ink,fontSize:14,fontWeight:'600'},searchLine:{flexDirection:'row',flexWrap:'wrap',alignItems:'stretch',gap:8},
 field:{flexGrow:1,flexBasis:180,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12,borderWidth:1,borderColor:'#95A59B',borderRadius:7,backgroundColor:c.paper},
 input:{color:c.ink,minWidth:0,flex:1,minHeight:46,fontSize:16},submit:{minHeight:46,paddingHorizontal:19,borderRadius:7,justifyContent:'center',alignItems:'center',backgroundColor:c.accent},
 disabled:{backgroundColor:'#536B60'},submitText:{fontSize:16,color:'white',fontWeight:'700'},detail:{gap:10},message:{color:c.muted,fontSize:16,lineHeight:24},
 results:{gap:2,marginTop:16},result:{minHeight:61,paddingVertical:10,borderBottomWidth:1,borderColor:c.line,flexDirection:'row',alignItems:'center',gap:12},
 resultText:{flex:1,gap:3},name:{color:c.ink,fontWeight:'600',fontSize:16},link:{alignSelf:'flex-start',minHeight:44,justifyContent:'center'},
});
