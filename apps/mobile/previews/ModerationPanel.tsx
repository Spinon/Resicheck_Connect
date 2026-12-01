import {adminUuid,type ModerationKind} from '../../../packages/chat-client/src/membership-admin.ts';
import React,{useEffect,useRef,useState} from 'react';
import {ScrollView,Text,TextInput,View} from 'react-native';
import {AdminPanelButton as Button} from '../src/MembershipAdminView.tsx';

type Action='suspend'|'ban'|'revoke';
type State='clear'|'suspended'|'banned'|'revoked'|'expired';
export type Target={kind:'account'|'company';target:string;label:string};
type Review={kind:Target['kind'];target:string;revision:string;state:State;endsAt:string|null;actions:Action[]};
type Command={p_kind:Target['kind'];p_target:string;p_action:Action;p_expected_revision:string;p_operation:string;p_reason:string;p_ends_at:string|null;p_confirmed:true};
type Receipt={kind:Target['kind'];target:string;revision:string;operation:string;action:Action;reason:string;at:string;endsAt:string|null;before:State;after:State};
export type ModerationPort={
 review:(input:{p_kind:Target['kind'];p_target:string})=>Promise<Review>;
 confirm:(command:Command)=>Promise<Receipt>;
};
const actions={suspend:'Suspender',ban:'Banir',revoke:'Revogar medida'};
const states={clear:'Sem medida',suspended:'Suspensa',banned:'Banida',revoked:'Revogada',expired:'Expirada'};
const kindName={account:'Conta',company:'Empresa'};
const field={borderWidth:1,borderColor:'#8DAE9B',padding:10,minHeight:46,borderRadius:8} as const;
function stamp(value:string){return new Date(value).toLocaleString('pt-BR',{timeZone:'UTC'})+' UTC';}

// Product navigation accepts an exact reference for a kind authorized by the server.
export function ModerationPanel({enabled=false,targets,kinds=[],port,createId}:{kinds?:ModerationKind[];enabled?:boolean;targets:Target[];port:ModerationPort;createId:()=>string}){
 const [selected,setSelected]=useState<Target|null>(null);
 const [kind,setKind]=useState<ModerationKind>('company'),[reference,setReference]=useState('');
 const activeKind=kinds.includes(kind)?kind:kinds[0];
 const id=reference.trim().toLowerCase();
 if(!enabled)return null;
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:20,gap:12}}>
   <Text accessibilityRole="header" style={{fontSize:24,fontWeight:'700'}}>Moderação</Text>
   {selected?<TargetForm key={selected.kind+selected.target} target={selected} port={port} createId={createId} back={()=>setSelected(null)}/>:
     activeKind?<View style={{gap:12}}>
       {kinds.map(k=><Button key={k} label={kindName[k]} icon="search" selected={activeKind===k} press={()=>setKind(k)}/>)}
       <TextInput accessibilityLabel="Referência do alvo" placeholder="Referência do alvo" autoCapitalize="none"
         autoCorrect={false} value={reference} onChangeText={setReference} style={field}/>
       <Button label="Consultar alvo" icon="search" disabled={!adminUuid(id)} press={()=>setSelected({kind:activeKind,target:id,label:id})}/>
     </View>:targets.map(t=><Button key={t.kind+t.target} icon="search" label={kindName[t.kind]+' · '+t.label} press={()=>setSelected(t)}/>)}
 </ScrollView>;
}
function TargetForm({target:t,port,createId,back}:{target:Target;port:ModerationPort;createId:()=>string;back:()=>void}){
 const [review,setReview]=useState<Review|null>(null),[action,setAction]=useState<Action|null>(null);
 const [reason,setReason]=useState(''),[minutes,setMinutes]=useState('');
 const [command,setCommand]=useState<Command|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null);
 const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [uncertainOperation,setUncertainOperation]=useState<string|null>(null);
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{
   let live=true;setReview(null);setNotice('Consultando…');
   port.review({p_kind:t.kind,p_target:t.target}).then(r=>{
     if(!live)return;
     if(r.kind!==t.kind||r.target!==t.target||!Object.hasOwn(states,r.state)||!/^\d+$/.test(r.revision)
       ||!Array.isArray(r.actions)||r.actions.some(a=>!Object.hasOwn(actions,a)))throw Error();
     setReview(r);setNotice(r.actions.length?'':'Nenhuma ação disponível para este estado.');
   }).catch(()=>{if(live)setNotice('Consulta indisponível para esta sessão.');});
   return()=>{live=false;};
 },[port,t,reload]);
 function prepare(){
   if(!review||!action||!review.actions.includes(action)||!reason.trim())return;
   let end=null;
   if(action==='suspend'){
     const deadline=new Date(Date.now()+Number(minutes)*60000);
     if(!/^[1-9]\d*$/.test(minutes)||!Number.isFinite(deadline.getTime())){setNotice('Informe um prazo válido em minutos.');return;}
     end=deadline.toISOString();
   }
   setNotice('');setUncertainOperation(null);setCommand({p_kind:t.kind,p_target:t.target,p_action:action,p_expected_revision:review.revision,
     p_operation:createId(),p_reason:reason.trim(),p_ends_at:end,p_confirmed:true});
 }
 async function confirm(){
   if(!command||lock.current)return;
   lock.current=true;setBusy(true);setNotice('');
   try{
     const r=await port.confirm(command);
     if(!alive.current)return;
     if(r.operation!==command.p_operation||r.kind!==t.kind||r.target!==t.target||r.action!==command.p_action||
        r.reason!==command.p_reason||BigInt(r.revision)!==BigInt(command.p_expected_revision)+1n||
        !Object.hasOwn(states,r.before)||r.after!==({suspend:'suspended',ban:'banned',revoke:'revoked'} as const)[r.action]||
        (command.p_ends_at===null?r.endsAt!==null:Date.parse(command.p_ends_at)!==Date.parse(r.endsAt??''))||
        !Number.isFinite(Date.parse(r.at)))throw Error();
     setReceipt(r);setUncertainOperation(null);setCommand(null);
   }catch(e){
     if(!alive.current)return;
     if(e instanceof Error&&e.message==='MODERATION_REFUSED'){
       setCommand(null);setReview(null);setAction(null);
       setNotice(uncertainOperation===command.p_operation?'':'A ação foi recusada. Consulte o estado novamente.');
     }else{
       setUncertainOperation(command.p_operation);
       setNotice('Resultado incerto. Confirme novamente para conferir a mesma operação.');
     }
   }finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 return <View style={{gap:12}}>
   <Text accessibilityRole="header">{kindName[t.kind]+' · '+t.label}</Text>
   <Text selectable>{t.target}</Text>
   {receipt?<><Text accessibilityRole="header">Comprovante de auditoria</Text>
     <Text>{states[receipt.before]+' → '+states[receipt.after]}</Text><Text>{receipt.reason}</Text>
     <Text>{stamp(receipt.at)}</Text>{receipt.endsAt&&<Text>{'Término em '+stamp(receipt.endsAt)}</Text>}
     <Text selectable>{receipt.operation}</Text></>:
    <>{review&&<Text>{'Estado atual · '+states[review.state]}</Text>}
      {review?.endsAt&&<Text>{'Término da suspensão em '+stamp(review.endsAt)}</Text>}
      {command?<><Text accessibilityRole="header">Revisar decisão</Text><Text>{actions[command.p_action]}</Text>
        <Text>{command.p_reason}</Text><Text>{command.p_ends_at?stamp(command.p_ends_at):command.p_action==='ban'?'Prazo indeterminado':'Encerrar a medida vigente'}</Text>
        <Button label="Confirmar decisão" icon="check" disabled={busy} press={confirm}/>
        {!notice&&!busy&&<Button label="Editar" icon="back" press={()=>setCommand(null)}/>}</>:
       <>{review?.actions.map(a=><Button key={a} selected={action===a} label={actions[a]} icon="check" press={()=>{setAction(a);setNotice('');}}/>)}
         {action&&review&&<><TextInput accessibilityLabel="Motivo" placeholder="Motivo" value={reason} maxLength={500} onChangeText={setReason} style={field}/>
          {action==='suspend'&&<TextInput accessibilityLabel="Prazo em minutos" placeholder="Prazo em minutos" value={minutes} keyboardType="number-pad" onChangeText={setMinutes} style={field}/>}
          <Button label="Revisar decisão" icon="search" disabled={!reason.trim()||(action==='suspend'&&!minutes)} press={prepare}/></>}
         {!review&&notice!=='Consultando…'&&<Button label="Consultar novamente" icon="refresh" press={()=>setReload(n=>n+1)}/>}</>}
    </>}
   {uncertainOperation&&<View style={{gap:4}}>
     {!command&&<Text accessibilityLiveRegion="polite">O resultado da primeira tentativa continua incerto. Confira o estado do alvo. Guarde a referência para conferência por um operador autorizado.</Text>}
     <Text selectable>{'Referência da operação: '+uncertainOperation}</Text>
   </View>}
   {notice!==''&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
   {!command&&<Button label="Voltar aos alvos" icon="back" press={back}/>}
 </View>;
}
