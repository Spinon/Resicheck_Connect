import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View,StyleSheet} from 'react-native';
import type {MembershipAdminRpc} from '../../../packages/chat-client/src/membership-admin.ts';

type Rpc=MembershipAdminRpc;
type Row={id:string;name:string;from?:string;offer?:string;to?:string};
type Answer={self?:boolean;admin?:boolean;companies?:Row[];received?:Row[];people?:Row[];matches?:Row[];
  id?:string;name?:string;from?:string;token?:string;review?:string;error?:string;state?:string};
const prefix='https://connect.resicheck.com.br/#sucessao=';
const failures:Record<string,string>={
 reauth:'Entre novamente e confirme em até cinco minutos. Use o segundo fator se estiver ativado.',
 request:'Cancele primeiro o pedido de cadastro de empresa que está em análise.',
 reason:'Informe o motivo em pelo menos oito caracteres.',
 transfer:'A gestão ainda está vinculada. Aguarde o aceite em todas as empresas e atualize.'
};
class SessionDenied extends Error {}
async function call(rpc:Rpc,p:Record<string,string>):Promise<Answer>{
 const res=await rpc({name:'connect_account_exit_v1',params:{p}},new AbortController().signal);
 if(res.error?.code==='42501')throw new SessionDenied();
 if(res.error||!res.data||typeof res.data!=='object')throw Error();
 return res.data as Answer;
}
export function useExitAccess(rpc:Rpc|undefined,role:'self'|'admin'){
 const [grant,set]=useState<{rpc:Rpc;role:string}>();
 useEffect(()=>{
   let live=true;
   if(rpc)void call(rpc,{action:'menu'}).then(r=>{if(live)set(r[role]===true?{rpc,role}:undefined);}).catch(()=>{if(live)set(undefined);});
   return ()=>{live=false;};
 },[rpc,role]);
 return !!rpc&&grant?.rpc===rpc&&grant.role===role;
}
export function SuccessionReview({rpc,token,close,logout}:{rpc:Rpc;token:string;close:()=>void;logout:()=>void}){
 const [offer,set]=useState<Answer>(),[error,fail]=useState(false),[busy,wait]=useState(false);
 const live=useRef(false);
 useEffect(()=>{
   let current=true;live.current=true;
   void call(rpc,{action:'link',token}).then(a=>{if(current){if(a.id&&a.name&&a.from)set(a);else fail(true);}}).catch(()=>{if(current)fail(true);});
   return ()=>{current=false;live.current=false;};
 },[rpc,token]);
 async function decide(action:'accept'|'decline'){
   if(!offer?.id||busy)return;
   wait(true);
   try{
     const a=await call(rpc,{action,id:offer.id,token});
     if(!live.current)return;
     if(a.state!==action)throw Error();
     close();if(action==='accept')logout();
   }catch{if(live.current){wait(false);fail(true);}}
 }
 return <View style={{margin:24,maxWidth:520,gap:12}}>
   <Text style={s.heading}>Transferência de gestão</Text>
   {error?<Text>Não foi possível confirmar a proposta para esta conta. Confira o destinatário e a validade do link.</Text>
    :!offer||busy?<Text>Verificando…</Text>:<>
     <Text style={s.label}>{offer.name} · Convite de {offer.from}</Text>
     <Text>Você deixará de ser funcionário e assumirá a gestão da empresa. Entre novamente após aceitar.</Text>
     <Action title="Aceitar gestão" run={()=>void decide('accept')}/>
     <Action title="Recusar" run={()=>void decide('decline')}/>
    </>}
   {!busy&&<Action title="Voltar sem aceitar" run={close}/>}
 </View>;
}
function Action({title,run,danger=false}:{title:string;run:()=>void;danger?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={run} style={s.action}>
  <Text style={[s.label,danger&&s.danger]}>{title}</Text></Pressable>;
}
function Field({label,value,set}:{label:string;value:string;set:(value:string)=>void}){
 return <TextInput accessibilityLabel={label} placeholder={label} value={value} onChangeText={set}
   autoCapitalize="none" autoCorrect={false} maxLength={300} style={s.field}/>;
}
export function AccountExit({rpc,admin=false,onExit}:{rpc?:Rpc;admin?:boolean;onExit?:()=>void}){
 const can=useExitAccess(rpc,admin?'admin':'self');
 return can&&rpc?<Panel rpc={rpc} admin={admin} leave={onExit}/>:null;
}
function Panel({rpc,admin,leave}:{rpc:Rpc;admin:boolean;leave?:()=>void}){
 const [open,show]=useState(false),[busy,wait]=useState(false),[notice,say]=useState('');
 const [data,save]=useState<Answer>({}),[company,pick]=useState<Row>(),[people,display]=useState<Row[]>([]);
 const [first,filter]=useState(false),[query,search]=useState(''),[target,select]=useState<Row>();
 const [reason,explain]=useState(''),[phrase,type]=useState(''),[review,check]=useState<Answer>();
 const [url,link]=useState(''),[input,write]=useState(''),[incoming,receive]=useState<Row>();
 const live=useRef(0),lock=useRef(false);
 useEffect(()=>()=>{live.current++;},[rpc]);
 const expected=admin?'EXCLUIR CONTA':'EXCLUIR MINHA CONTA';
 function clear(){
   pick(undefined);display([]);search('');select(undefined);check(undefined);explain('');type('');
   link('');write('');receive(undefined);filter(false);save({});
 }
 async function execute(p:Record<string,string>,done:(a:Answer)=>void){
   if(lock.current)return;
   const epoch=live.current;lock.current=true;wait(true);say('');
   try{
     const a=await call(rpc,p);
     if(epoch!==live.current)return;
     if(a.error)say(failures[a.error]??'Ação indisponível.');
     else done(a);
   }catch(error){
     if(epoch!==live.current)return;
     if(error instanceof SessionDenied&&leave){clear();show(false);leave();return;}
     say('Não foi possível confirmar. Atualize a situação antes de tentar novamente.');
   }
   finally{lock.current=false;if(epoch===live.current)wait(false);}
 }
 useEffect(()=>{
   function invalidate(){
     live.current++;clear();wait(false);show(false);say('');
   }
   const sub=AppState.addEventListener('change',s=>{if(s!=='active')invalidate();});
   const hide=()=>{if(document.visibilityState==='hidden')invalidate();};
   if(typeof document!=='undefined')document.addEventListener('visibilitychange',hide);
   return ()=>{sub.remove();if(typeof document!=='undefined')document.removeEventListener('visibilitychange',hide);};
 },[rpc]);
 function refresh(){clear();say('');show(true);if(!admin)void execute({action:'list'},save);}
 function decide(r:Row,accept:boolean,token?:string){
   void execute({action:accept?'accept':'decline',id:r.id,...(token?{token}:{})},()=>{
     clear();say(accept?'Gestão transferida. Entre novamente para usar o novo papel.':'Proposta recusada.');
   });
 }
 const proposal=(r:Row,key?:string)=><View key={r.id}>
   <Text style={s.label}>{r.name} · {r.from} propõe transferir a gestão para você.</Text>
   <Text>Ao aceitar, você passa de funcionário a gestor e assume a responsabilidade pela empresa.</Text>
   <Action title="Aceitar gestão" run={()=>decide(r,true,key)}/>
   <Action title="Recusar" run={()=>decide(r,false,key)}/>
 </View>;
 function searchPeople(c:Row,value:string){
   pick(c);display([]);select(undefined);
   void execute({action:'people',company:c.id,name:value},a=>display(a.people??[]));
 }
 function offer(r:Row,method:string){
   if(!company)return;
   void execute({action:'offer',company:company.id,target:r.id,method},a=>{
     clear();if(a.token)link(prefix+a.token);
     say('Aguardando aceite de '+r.name+'. A proposta vale por um dia. A gestão continua com você.');
   });
 }
 const title=admin?'Excluir conta de usuário':'Gestão e exclusão da conta';
 if(!open)return <Action title={title} run={refresh}/>;
 return <View style={s.section}>
  <Text style={s.heading} accessibilityRole="header">{title}</Text>
  {!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
  {busy?<Text>Verificando…</Text>:<>
   {review?<View>
    <Text style={s.label}>Excluir a conta de {review.name}?</Text>
    <Text>O acesso e os vínculos serão encerrados. Mensagens, mídias e registros de auditoria permanecem. Confirme em até dois minutos.</Text>
    <Text>Digite {expected}</Text><Field label="Confirmação" value={phrase} set={type}/>
    {phrase===expected&&review.review&&<Action danger title="Confirmar exclusão" run={()=>void execute({action:'confirm',review:review.review!,phrase},a=>{
      if(a.state!=='closing')return;
      clear();say('Conta encerrada. A remoção do acesso de login está em processamento.');if(!admin)leave?.();
    })}/>}
    <Action title="Cancelar exclusão" run={refresh}/>
   </View>:<>
    {admin?<View>
      <Field label="Nome completo do usuário" value={query} set={v=>{search(v);select(undefined);explain('');}}/>
      <Action title="Localizar conta" run={()=>void execute({action:'lookup',name:query},a=>{
       select(undefined);if(a.matches?.length===1)select(a.matches[0]);else say('Nenhuma conta elegível ou nome ambíguo. Confira o destinatário.');
      })}/>
      {target&&<><Text>{target.name} · {target.id.slice(-8)}</Text><Field label="Motivo para auditoria" value={reason} set={explain}/></>}
    </View>:<>
      <Text>Antes de sair, transfira todas as empresas que você gere. Só o aceite conclui a mudança.</Text>
      {data.companies?.map(c=><View key={c.id}><Text style={s.label}>{c.name}</Text>
       {c.offer?<><Text>Aguardando {c.to}</Text>
         <Action title="Cancelar proposta" run={()=>void execute({action:'withdraw',id:c.offer!},()=>{clear();say('Proposta cancelada. Atualize a situação.');})}/></>:
        <Action title={'Transferir gestão · '+c.name} run={()=>{search('');filter(false);searchPeople(c,'');}}/>}
      </View>)}
      {company&&<>
       <Text style={s.label}>{company.name} · Funcionários ativos</Text>
       <Field label="Buscar funcionário" value={query} set={v=>{search(v);display([]);select(undefined);}}/>
       <Action title="Buscar na empresa" run={()=>searchPeople(company,query)}/>
       <Action title={first?'Mostrar todos os resultados':'Filtrar por início do nome'} run={()=>{filter(!first);select(undefined);}}/>
       {people.filter(r=>!first||r.name.toLowerCase().startsWith(query.trim().toLowerCase())).map(r=>
        <Action key={r.id} title={r.name+' · '+r.id.slice(-8)} run={()=>select(r)}/>)}
       {!people.length&&<Text>Nenhum resultado selecionado. Busque pelo nome.</Text>}
       {target&&<><Text>Transferir {company.name} para {target.name} · {target.id.slice(-8)}? Após o aceite você deixará a gestão.</Text>
        <Action title="Propor transferência no aplicativo" run={()=>offer(target,'list')}/>
        <Action title="Criar link para esta pessoa" run={()=>offer(target,'link')}/></>}
      </>}
      {!!url&&<><Text>Envie somente ao destinatário. Ele pode colar o link aqui, em Minha conta.</Text><Text selectable>{url}</Text></>}
      {data.received?.map(r=>proposal(r))}
      <Field label="Link de sucessão recebido" value={input} set={v=>{receive(undefined);write(v.trim());}}/>
      <Action title="Conferir link" run={()=>{
       const token=input.slice(prefix.length);
       if(!input.startsWith(prefix)||!/^[0-9a-f]{64}$/.test(token)){say('Link inválido.');return;}
       void execute({action:'link',token},a=>{if(a.id&&a.name)receive({id:a.id,name:a.name,from:a.from});});
      }}/>
      {incoming&&proposal(incoming,input.slice(prefix.length))}
    </>}
    {(!admin||target)&&<Action danger title={admin?'Revisar exclusão':'Excluir minha conta'} run={()=>
     void execute(admin&&target?{action:'review',target:target.id,reason}:{action:'review'},a=>{if(a.review)check(a);})}/>}
    <Action title="Atualizar situação da conta" run={refresh}/>
   </>}
   <Action title="Fechar" run={()=>{clear();say('');show(false);}}/>
  </>}
 </View>;
}
const s=StyleSheet.create({
 section:{gap:8,paddingVertical:12},heading:{fontSize:18,fontWeight:'700',color:'#15392f'},
 label:{fontWeight:'600',fontSize:16,color:'#11634f'},danger:{color:'#a12c31'},
 action:{minHeight:48,justifyContent:'center'},field:{minHeight:48,borderBottomWidth:1,borderColor:'#6c897e',color:'#193c35'}
});
