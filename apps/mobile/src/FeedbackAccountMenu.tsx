import React,{useEffect,useMemo,useState} from 'react';
import {BackHandler,View} from 'react-native';
import {MenuBack} from './MenuNavigation.tsx';
import {AccountExit,useExitAccess} from './AccountExit.tsx';
import {InternalAdminHome,type AdminSection} from '../previews/InternalAdminHome.tsx';
import {AdminDirectory} from './AdminDirectory.tsx';
import {PersonalPendingPanel} from './PersonalPendingPanel.tsx';
import {FeedbackForm,FeedbackInbox,type FeedbackPort} from './Feedback.tsx';
import type {FeedbackName,FeedbackRpc} from '../../../packages/chat-client/src/feedback-command.ts';

export type RoleMenuNavigation = {
  onAdminStatus:(available:boolean)=>void;
  exitAdmin?:()=>void;
};
// Keep only the menu verdict for this authenticated session. Membership roles
// are resolved separately against the current directory on every render.
export function useSessionAdminMenu(sessionKey?:string) {
  const [confirmed,setConfirmed]=useState<string>();
  const onAdminStatus=React.useCallback((available:boolean)=>{
    setConfirmed(available?sessionKey:undefined);
  },[sessionKey]);
  return {confirmed:!!sessionKey && confirmed===sessionKey,onAdminStatus};
}
export type FeedbackMenuActions={onFeedback?:()=>void;onPlatformAdmin?:()=>void};
import {useMembershipAdminEntry} from './MembershipAdminSurface.tsx';
import type {MembershipAdminEntry} from './membership-admin-entry.ts';
import type {ModerationPort,Target} from '../previews/ModerationPanel.tsx';

export type ModerationMenu = {port:ModerationPort; targets:readonly Target[]};
import type {MembershipAdminRpc,ModerationKind} from '../../../packages/chat-client/src/membership-admin.ts';
type Screen='account'|'form'|'admin'|'inbox';
export function FeedbackAccountMenu({rpc,createId,children,membership,moderation,adminRpc,roleNavigation,pendingAccount=false}:{roleNavigation?:RoleMenuNavigation;pendingAccount?:boolean;adminRpc?:MembershipAdminRpc;membership?:MembershipAdminEntry|null;moderation?:ModerationMenu;rpc?:FeedbackRpc;createId:()=>string;
  children:(actions:FeedbackMenuActions, menuReady:boolean)=>React.ReactNode}){
  const canDelete=useExitAccess(adminRpc,'admin');
  const [screen,setScreen]=useState<Screen>('account');
  const [adminSection,setAdminSection]=useState<AdminSection>('directory');
  const membershipState=useMembershipAdminEntry(membership);
  const [grant,setGrant]=useState<{screen:Screen;pending:boolean;directory:boolean;unread:number|null;targets:Target[];kinds:ModerationKind[]}|null>(null);
  const liveModeration=useMemo<ModerationPort|undefined>(()=>adminRpc?{
    async review(params){
      const r=await adminRpc({name:'review_connect_moderation_v1',params},new AbortController().signal);
      if(r.error)throw Error('MODERATION_REFUSED');
      return r.data as Awaited<ReturnType<ModerationPort['review']>>;
    },
    async confirm(params){
      const r=await adminRpc({name:'confirm_connect_moderation_v1',params},new AbortController().signal);
      if(r.error)throw Error(r.error.code==='MODERATION_REFUSED'?'MODERATION_REFUSED':'MODERATION_UNAVAILABLE');
      return r.data as Awaited<ReturnType<ModerationPort['confirm']>>;
    }
  }:undefined,[adminRpc]);
  const port=useMemo(()=>{
    async function call<T>(name:FeedbackName,params:Record<string,unknown>):Promise<T>{
      if(!rpc)throw Error('Feedback indisponível');
      const result=await rpc({name,params},new AbortController().signal);
      if(result.error)throw Error('Feedback indisponível');
      return result.data as T;
    }
    const actions:FeedbackPort={
      submit:d=>call('submit_connect_feedback_v1',d),
      list:(before,f)=>call('page_connect_feedback_v1',f.query||f.category||f.read!==null||f.resolved!==null
        ?{p_before:before,p_query:f.query||null,p_category:f.category,p_read:f.read,p_resolved:f.resolved}
        :{p_before:before}),
      open:id=>call('open_connect_feedback_v1',{p_id:id}),
      triage:(id,action)=>call('triage_connect_feedback_v1',{p_id:id,p_action:action}),
    };
    return {actions,summary:()=>call<unknown>('summary_connect_feedback_v1',{})};
  },[rpc]);
  useEffect(()=>{
    if(screen!=='account'&&screen!=='admin')return;
    let live=true;
    setGrant(null);
    const summary=port.summary().then(value=>
      typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null).catch(()=>null);
    const targets=Promise.all((moderation?.targets??[]).map(async target=>{
      try {
        const review=await moderation!.port.review({p_kind:target.kind,p_target:target.target});
        return review.kind===target.kind&&review.target===target.target?target:null;
      } catch {return null;}
    }));
    const kinds=adminRpc?adminRpc({name:'connect_moderation_menu_v1',params:{}},new AbortController().signal).then(r=>
      !r.error && Array.isArray(r.data) && r.data.every(k=>k==='account'||k==='company')?r.data as ModerationKind[]:[]).catch(()=>[]):[];
    const pending=adminRpc?adminRpc({name:'admin_personal_pending_v1',params:{p_mode:'menu'}},new AbortController().signal)
      .then(reply=>!reply.error&&reply.data===true).catch(()=>false):false;
    const directory=adminRpc?adminRpc({name:'admin_directory_lookup_v1',params:{p_kind:'menu'}},new AbortController().signal)
      .then(reply=>!reply.error&&reply.data===true).catch(()=>false):false;
    Promise.all([summary,targets,kinds,pending,directory]).then(([unread,results,kinds,pending,directory])=>{
      if(live)setGrant({screen,pending,directory,unread,kinds,targets:results.filter((target):target is Target=>target!==null)});
    });
    return ()=>{live=false;};
  },[screen,port,moderation,adminRpc]);
  const current=grant?.screen===screen?grant:null;
  const available=current&&(!pendingAccount||membershipState.available||current.pending||current.directory)&&(canDelete||current.directory||current.pending||current.unread!==null||current.kinds.length>0||current.targets.length>0||membershipState.available);
  const onAdminStatus=roleNavigation?.onAdminStatus;
  React.useLayoutEffect(()=>{
    if(screen==='account'||screen==='admin') onAdminStatus?.(!!available);
  },[screen,available,onAdminStatus]);
  const exitRole=screen==='admin' && available ? roleNavigation?.exitAdmin : undefined;
  const back=()=>{
    setGrant(null);
    setScreen(screen==='inbox'?'admin':'account');
    if(exitRole){setAdminSection('directory');exitRole();}
  };
  useEffect(()=>{
    if(screen==='account'||membershipState.open)return;
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true;});
    return ()=>sub.remove();
  },[screen,membershipState.open,exitRole]);
  if(screen==='account')return <>{children({onFeedback:rpc?()=>setScreen('form'):undefined,
    onPlatformAdmin:available?()=>setScreen('admin'):undefined},!!current&&!membershipState.checking)}</>;
  if(screen==='admin'&&membershipState.open&&membership)return <InternalAdminHome membership={membership} createId={createId}/>;
  if(screen==='admin')return current&&available?<InternalAdminHome createId={createId} membership={membership??undefined}
    deletion={canDelete?<AccountExit rpc={adminRpc} admin/>:undefined} standalone={pendingAccount} section={adminSection} onSection={setAdminSection} onExit={back} exitLabel={exitRole?"Trocar papel":undefined}
    directory={current.directory&&adminRpc?<AdminDirectory rpc={adminRpc}/>:undefined}
    pending={current.pending&&adminRpc?<PersonalPendingPanel rpc={adminRpc}/>:undefined}
    targets={current.targets} kinds={current.kinds} moderation={current.kinds.length?liveModeration:current.targets.length?moderation?.port:undefined}
    feedback={current.unread===null?undefined:{unread:current.unread,open:()=>setScreen('inbox')}}/>:
    <View><MenuBack label="Voltar à minha conta" onPress={back}/></View>;
  return <View style={{flex:1}}><MenuBack label={screen==='inbox'?'Voltar à administração':'Voltar à minha conta'} onPress={back}/>
    {screen==='form'?<FeedbackForm submit={port.actions.submit} createId={createId}/>:<FeedbackInbox port={port.actions}/>}
  </View>;
}

/** The customer registration gate remains closed. The server has confirmed this
 * session can open the global panel. Each action still uses its own RPC. */
export function PendingOperatorMenu({rpc,adminRpc,membership,createId,children}:{
  rpc?:FeedbackRpc;adminRpc:MembershipAdminRpc;membership:MembershipAdminEntry;
  createId:()=>string;children:(open?:()=>void)=>React.ReactNode
}){
  return <FeedbackAccountMenu pendingAccount rpc={rpc} adminRpc={adminRpc} membership={membership} createId={createId}>
    {({onPlatformAdmin})=>children(onPlatformAdmin)}
  </FeedbackAccountMenu>;
}
