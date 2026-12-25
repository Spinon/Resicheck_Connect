import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,Text,View,StyleSheet} from 'react-native';
import {decodeCompanyPreview} from '../../../packages/chat-client/src/company-preview.ts';
import {canonicalRegistryCnpj} from '../../../packages/access/src/company-registry.ts';
import type {createConnectedCompanyRegistry} from './connected-company-registry.ts';

type App=ReturnType<typeof createConnectedCompanyRegistry>;
type Review={kind:'read'|'none'|'retry'|'retryName'|'uncertain'}|{kind:'offer'|'saving';name:string};
type Props={app:App;request:string;previous:string;children:React.ReactNode};

// A saved mismatch is a hint for the applicant. The proof and the final
// manager grant still require the regular check in this exact session.
export function PendingCompanyName({app,request,previous,children}:Props){
 const [review,setReview]=useState<Review>({kind:'read'});
 const [attempt,retry]=useState(0);
 const save=useRef<null|(()=>Promise<void>)>(null);
 useEffect(()=>{
  const owner=app.auth.currentLease(),controller=app.registry.snapshot().controller;
  const {scopeKey}=app.registration.snapshot(),ac=new AbortController();
  const {signal}=ac;
  const owns=(name:string)=>{
   const live=app.registration.snapshot(),row=live.companies[live.companyRequestIds.indexOf(request)];
   return !signal.aborted&&app.auth.currentLease()===owner&&!!owner&&app.gate.matches(owner)
    &&live.scopeKey===scopeKey&&live.stage==='status'&&!live.busy&&!live.accessReloadRequired
    &&row?.state==='pending'&&row.name===name&&row.representation==='unconfirmed';
  };
  const current=()=>owns(previous)&&app.registry.snapshot().controller===controller&&controller?.current()
   &&controller.snapshot().requestId===request&&!controller.snapshot().busy&&!controller.snapshot().uncertain;
  if(!owner||!current()){setReview({kind:'none'});return;}
  const rpc=(p_name:string|null)=>owner.onboarding({name:'review_pending_company_name_v1',
   params:{p_request:request,p_previous:previous,p_name}},signal);
  let mismatch=false;
  setReview({kind:'read'});
  void (async()=>{
   const hint=await rpc(null);
   if(!current())return;
   if(hint.error||!hint.data||typeof hint.data!=='object'||!('review' in hint.data))throw Error();
   if(hint.data.review===false){setReview({kind:'none'});return;}
   if(hint.data.review!==true||!('cnpj' in hint.data))throw Error();
   const cnpj=canonicalRegistryCnpj(hint.data.cnpj);
   if(!cnpj||cnpj!==hint.data.cnpj)throw Error();
   mismatch=true;
   const source=await owner.onboarding({name:'preview_company_registry_data_v1',params:{p_cnpj:cnpj}},signal);
   if(!current())return;
   if(source.error)throw Error();
   const preview=decodeCompanyPreview(source.data,cnpj);
   if(preview.state!=='found')throw Error();
   const name=preview.suggestions.name;
   if(name===previous){setReview({kind:'none'});return;}
   save.current=async()=>{
    if(!current()||!save.current)return;
    save.current=null;
    setReview({kind:'saving',name});
    try{
     const reply=await rpc(name);
     if(!current())return;
     if(reply.error||!reply.data||typeof reply.data!=='object'||!('updated' in reply.data)||reply.data.updated!==true)throw Error();
     // Recovery unmounts this panel. The host fences the fresh read, and
     // only a reloaded pending request with the same id may start a check.
     const refresh=new AbortController();
     await app.registration.bind().onRefresh(refresh.signal);
     const live=app.registration.snapshot(),row=live.companies[live.companyRequestIds.indexOf(request)];
     if(live.scopeKey===scopeKey&&live.stage==='status'&&!live.busy&&!live.accessReloadRequired
       &&app.auth.currentLease()===owner&&app.gate.matches(owner)&&row?.name===name
       &&row.state==='pending'&&row.representation==='unconfirmed')app.registry.checkSubmitted(request);
    }catch{if(current())setReview({kind:'uncertain'});}
   };
   setReview({kind:'offer',name});
  })().catch(()=>{if(current())setReview({kind:mismatch?'retryName':'retry'});});
  return ()=>{ac.abort();save.current=null;};
 },[app,request,previous,attempt]);
 if(review.kind==='none')return <>{children}</>;
 if(review.kind==='read')return <View><ActivityIndicator/><Text>Conferindo pedido salvo…</Text></View>;
 if(review.kind==='uncertain')return <Text accessibilityRole="alert">Não foi possível confirmar a correção. Volte ao cadastro e atualize o andamento antes de continuar.</Text>;
 if(review.kind==='retryName')return <View style={{gap:12}}>
  <Text accessibilityRole="header" style={{fontSize:20,fontWeight:'700'}}>Corrigir razão social</Text>
  <Text accessibilityLiveRegion="polite">O nome enviado não conferiu com o CNPJ. Seu pedido está salvo e a empresa ainda não está ativa.</Text>
  <Text>Não conseguimos buscar o nome oficial agora. Tente de novo aqui, sem criar outro pedido.</Text>
  <Action label="Buscar razão social novamente" run={()=>retry(n=>n+1)}/>
 </View>;
 if(review.kind==='retry')return <><Text>Não foi possível conferir o andamento agora. Seu pedido continua salvo.</Text>
  <Action label="Buscar razão social novamente" run={()=>retry(n=>n+1)}/>{children}</>;
 if(!('name' in review))return null;
 return <View style={{gap:12}}>
  <Text accessibilityRole="header" style={{fontSize:20,fontWeight:'700'}}>Corrigir razão social</Text>
  <Text>Seu pedido está salvo, mas a empresa ainda não está ativa. A razão social do CNPJ é</Text>
  <Text style={{fontWeight:'700',fontSize:18}}>{review.name}</Text>
  <Text>O CNPJ e o nome fantasia serão mantidos.</Text>
  {review.kind==='saving'?<ActivityIndicator accessibilityLabel="Salvando correção"/>:<Action label="Usar razão social do CNPJ e conferir" run={()=>{void save.current?.();}}/>}
 </View>;
}
function Action({label,run}:{label:string;run:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} style={styles.button} onPress={run}>
  <Text style={{fontWeight:'700',color:'white'}}>{label}</Text></Pressable>;
}
const styles=StyleSheet.create({button:{padding:16,borderRadius:12,backgroundColor:'#185C45'}});
