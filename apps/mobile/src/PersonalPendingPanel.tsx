import React,{useEffect,useState} from 'react';
import {AppState,ScrollView,Text,View} from 'react-native';
import {adminUuid,type MembershipAdminRpc} from '../../../packages/chat-client/src/membership-admin.ts';
import {AdminPanelButton as Button} from './MembershipAdminView.tsx';

type RequestRow={subject:string;request:string;name:string;created:string;state:'pending'};
type Detail=Pick<RequestRow,'name'|'created'|'state'>&{emailConfirmed:boolean|null;identity:'unconfirmed'|'confirmed'|'disputed'|null};
type Response={items:RequestRow[];next:string|null}|Detail;
type Query={mode:'list';after:string|null}|{mode:'detail';row:RequestRow};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validBase=(v:Record<string,unknown>)=>typeof v.name==='string'&&v.name.trim().length>0&&
  typeof v.created==='string'&&Number.isFinite(Date.parse(v.created))&&v.state==='pending';
const isRow=(v:unknown):v is RequestRow=>object(v)&&validBase(v)&&adminUuid(v.subject)&&adminUuid(v.request);
function parse(data:unknown,query:Query):Response{
  if(!object(data))throw Error();
  if(query.mode==='list'&&Array.isArray(data.items)&&data.items.length<=20&&data.items.every(isRow)&&
    (data.next===null||adminUuid(data.next)&&data.next===data.items.at(-1)?.subject))
    return {items:data.items,next:data.next};
  if(query.mode==='detail'&&validBase(data)&&(typeof data.emailConfirmed==='boolean'||data.emailConfirmed===null)&&
    [null,'unconfirmed','confirmed','disputed'].includes(data.identity as Detail['identity']))return data as Detail;
  throw Error();
}
const firstPage:Query={mode:'list',after:null};
const stamp=(value:string)=>new Date(value).toLocaleString('pt-BR');

export function PersonalPendingPanel({rpc}:{rpc:MembershipAdminRpc}){
  const [query,setQuery]=useState<Query>(firstPage);
  const [result,setResult]=useState<{query:Query;rpc:MembershipAdminRpc;value:Response|null}|null>(null);
  const [visible,setVisible]=useState(AppState.currentState!=='background');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{setResult(null);setVisible(state==='active');});
    return ()=>sub.remove();
  },[]);
  useEffect(()=>{
    setResult(null);
    if(!visible)return;
    const ctrl=new AbortController();
    const params=query.mode==='list'?{p_mode:'list' as const,p_after:query.after}:
      {p_mode:'detail' as const,p_subject:query.row.subject,p_request:query.row.request};
    rpc({name:'admin_personal_pending_v1',params},ctrl.signal).then(reply=>{
      if(reply.error)throw Error();
      const value=parse(reply.data,query);
      if(!ctrl.signal.aborted)setResult({query,rpc,value});
    }).catch(()=>{if(!ctrl.signal.aborted)setResult({query,rpc,value:null});});
    return ()=>ctrl.abort();
  },[rpc,query,visible,retry]);
  const ready=visible&&result?.query===query&&result.rpc===rpc?result:null;
  return <ScrollView contentContainerStyle={{padding:20,gap:14}}>
    <Text accessibilityRole="header">Cadastros pessoais</Text>
    {query.mode==='detail'&&<Button label="Voltar à fila" icon="back" press={()=>setQuery(firstPage)}/>}
    {!ready?<Text accessibilityLiveRegion="polite">Consultando pendências…</Text>:!ready.value?<View>
      <Text>Consulta indisponível. O pedido pode ter sido encerrado ou seu acesso pode ter mudado.</Text>
      <Button label="Consultar novamente" icon="search" press={()=>{setResult(null);setRetry(v=>v+1);}}/></View>:
      'items' in ready.value?<View style={{gap:12}}>
        {ready.value.items.length===0&&<Text>Nenhum cadastro pessoal pendente nesta página.</Text>}
        {ready.value.items.map(row=><Button key={row.request} label={row.name+' · Pendente · '+stamp(row.created)}
          icon="user" press={()=>setQuery({mode:'detail',row})}/>)}
        {ready.value.next&&<Button label="Próxima página" icon="search" press={()=>{if(ready.value&&'items' in ready.value)setQuery({mode:'list',after:ready.value.next});}}/>}
        {query.mode==='list'&&query.after&&<Button label="Início da fila" icon="back" press={()=>setQuery(firstPage)}/>}
      </View>:<View style={{gap:10}}>
        <Text accessibilityRole="header">{ready.value.name}</Text>
        <Text>Solicitação de {stamp(ready.value.created)}</Text><Text>Cadastro pessoal: pendente</Text>
        <Text>E-mail: {ready.value.emailConfirmed===null?'sem informação':ready.value.emailConfirmed?'confirmado':'não confirmado'}</Text>
        <Text>Identidade: {ready.value.identity===null?'sem informação':{unconfirmed:'não verificada',confirmed:'verificada',disputed:'contestada'}[ready.value.identity]}</Text>
        <Text>O pedido ainda não tem uma decisão de cadastro registrada. O motivo e o início de uma análise não constam nesta consulta.</Text>
        {ready.value.emailConfirmed===false&&<Text>O titular pode conferir a confirmação do e-mail no seu cadastro.</Text>}
        <Text>O titular pode revisar seus dados em Meu cadastro. Acompanhe a situação consultando a fila novamente.</Text>
      </View>}
  </ScrollView>;
}
