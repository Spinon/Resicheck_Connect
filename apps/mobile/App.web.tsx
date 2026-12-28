import {ReleaseNotesView} from './src/ReleaseNotesView.tsx';
import {AccountExit,SuccessionReview} from './src/AccountExit.tsx';
import {CompanyNameSettings} from './src/CompanyNameSettings.tsx';
import {ConnectedAppBar} from './src/ConnectedSettingsView.tsx';
import {ownChatMembership} from './src/own-chat-membership.ts';
import {hasAlternativeRole} from './src/active-experience.ts';
import {leaveRoleArea} from './src/leave-role-area.ts';
import {ExperienceEntry} from './previews/ExperienceEntry.web.tsx';
import {openPatientDefault} from './src/patient-company-preference.ts';
import {ConnectVersionFooter} from './src/ConnectBuildInfo.tsx';
import {PendingAccountView} from './src/PendingAccountView.tsx';
import {FeedbackAccountMenu,PendingOperatorMenu,useSessionAdminMenu,type FeedbackMenuActions} from './src/FeedbackAccountMenu.tsx';
import {MembershipAdminSurface,useMembershipAdminEntry} from './src/MembershipAdminSurface.tsx';
import {MembershipFactorView,useFactorChallenge} from './src/MembershipFactorView.tsx';
import{createNormalConversationImages,type NormalConversationImages}from'./src/normal-conversation-images.ts';
import{NormalImageComposer}from'./src/NormalImageComposer.tsx';
import{createWebLocalImage}from'./src/web-local-image.ts';
import{createWebReceivedImage,createWebThumbnail}from'./src/web-received-image.ts';
import{webImageDigest}from'./src/web-image-digest.ts';
import{MembershipInviteSurface}from './src/MembershipInviteSurface.tsx';
import {takeSignupReturn} from './src/signup-return.ts';
import {createInviteTab} from './src/web/invite-tab.ts';
import{takeWebMembershipInvite}from './src/membership-invite-links.ts';
import {createMessageSeenBinding} from './src/message-seen-binding.ts';
import {webReadingAllowed} from './src/web-message-reading.ts';
import{webConversationCache}from './src/web-conversation-cache.ts';
import {AudioBusy} from './src/AudioControls.tsx';
import {recordingBlocksNavigation} from './src/scoped-recording-host.ts';
import {soleTeamMember,createConnectedNavigation,leaveConnectedConversation,type ConnectedScreen} from './src/connected-navigation.ts';
import {ConnectWebShell,WebAccount,WebContentPanel,WebBrand,type WebDestination} from './src/web/ConnectWebShell.tsx';
import {ConnectedCompanyView} from './src/ConnectedCompanyView.tsx';
import './src/web/connect-web.css';
import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {Image,Pressable,ScrollView,StyleSheet,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {createConnectedCompanyRegistry as createApp} from './src/connected-company-registry.ts';
import {CompanyRegistryRegistrationView} from './src/CompanyRegistryRegistrationView.tsx';
import {connectedMembershipManagementConfig} from './src/connected-membership-management.ts';
import {MembershipHostView} from './src/MembershipHostView.tsx';
import {RecentConversationView} from './src/RecentConversationView.tsx';
import {PendingRegistrationHostView} from './src/PendingRegistrationHostView.tsx';
import {createDraftExitGuard} from './src/draft-exit-guard.ts';
import {ReturnConfirmationSetting} from './src/ReturnConfirmationSetting.tsx';
import {requireConfirmation,type ConfirmationStore} from './src/return-confirmation.ts';
const returnSettings:ConfirmationStore={read:key=>window.localStorage.getItem(key),write:(key,value)=>window.localStorage.setItem(key,value)};
import {bindBrowserLifecycle} from './src/web/browser-lifecycle.ts';
import {ConnectIcon} from './src/ConnectIcon.tsx';
import {createWebRecordingHost} from './src/web-recording-host.ts';
import {createConnectedWebAudioCandidate} from './src/connected-web-audio-candidate.ts';
import {ScopedAudioComposer} from './src/ScopedAudioComposer.tsx';
const logo=require('./assets/resicheck-icon-round.png');
type App=ReturnType<typeof createApp>;
const schedule=(fn:()=>void,ms:number)=>{const timer=setTimeout(fn,ms);return()=>clearTimeout(timer);};
function Button({label,onPress,quiet=false,disabled=false}:{label:string;onPress:()=>void;quiet?:boolean;disabled?:boolean}){return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{disabled}} onPress={onPress} style={({pressed})=>[s.button,quiet&&s.quiet,(pressed||disabled)&&{opacity:.6}]}><Text style={[s.buttonText,quiet&&s.quietText]}>{label}</Text></Pressable>;}
function Brand(){return <View style={s.brand}><Image source={logo} style={s.logo}/><View><Text style={s.brandName}>ResiCheck <Text style={s.brandLight}>Connect</Text></Text><Text style={s.caption}>Empresas ao seu alcance.</Text></View></View>;}
function Notice({children,busy=false}:{children:React.ReactNode;busy?:boolean}){return <View style={s.center}>{busy?<AudioBusy label={typeof children==='string'?children:'Carregando…'}/>:<><ConnectIcon name="chat" size={48} color="#17644B"/><Text style={s.emptyTitle}>{children}</Text></>}</View>;}
function Login({app,onCreateAccount,onForgotPassword,signupReturn}:{signupReturn?:boolean;app:App;onCreateAccount:()=>void;onForgotPassword:()=>void}){
 const wide=useWindowDimensions().width>=900;
 const auth=useSyncExternalStore(app.auth.subscribe,app.auth.snapshot,app.auth.snapshot);
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[invalid,setInvalid]=useState(false);
 const busy=!['signed-out','authenticated'].includes(auth.status);
 const submit=()=>{if(!email.trim()||!password){setInvalid(true);return;}setInvalid(false);const p=password;setPassword('');void app.auth.signIn(email.trim(),p);};
 return <ScrollView style={{flex:1}} contentContainerStyle={[s.loginPage,!wide&&{flexDirection:'column',flexWrap:'nowrap'}]}><View style={[s.loginIntro,!wide&&{flexGrow:0,flexBasis:'auto',padding:24,gap:16}]}><Brand/><Text accessibilityRole="header" style={[s.heroTitle,!wide&&{fontSize:30,lineHeight:38}]}>Empresas ao
seu alcance.</Text>{wide&&<><Text style={s.heroBody}>Um espaço simples para conversar com suas empresas e acompanhar seus vínculos.</Text><Text style={s.eyebrow}>VERSÃO WEB DE TESTES</Text></>}</View><View style={[s.loginPanel,!wide&&{flexBasis:'auto',padding:24}]}><View style={s.loginForm}><Text accessibilityRole="header" style={s.formTitle}>Bom ter você aqui</Text><Text style={s.body}>{signupReturn?'Se recebeu um convite, volte à aba do convite ou reabra o link recebido para entrar. Se criou a conta no Android, volte ao aplicativo e entre por lá.':'Entre com sua conta do Connect.'}</Text><Text style={s.label}>E-mail</Text><TextInput accessibilityLabel="E-mail" textContentType="emailAddress" autoComplete="email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} value={email} onChangeText={setEmail} style={s.input}/><Text style={s.label}>Senha</Text><TextInput accessibilityLabel="Senha" textContentType="password" autoComplete="off" secureTextEntry value={password} onChangeText={setPassword} onSubmitEditing={submit} style={s.input}/>{invalid&&<Text accessibilityRole="alert" style={s.error}>Preencha seu e-mail e sua senha.</Text>}{auth.error&&<Text accessibilityRole="alert" style={s.error}>Não foi possível entrar. Confira os dados e tente novamente.</Text>}<Button label={busy?'Entrando…':'Entrar'} disabled={busy} onPress={submit}/><Button label="Esqueci minha senha" quiet disabled={busy} onPress={onForgotPassword}/><Button label="Criar uma conta" quiet disabled={busy} onPress={onCreateAccount}/><Button label="Primeiro acesso administrativo" quiet disabled={busy} onPress={()=>window.location.assign('./primeiro-acesso-adm/')}/><Text style={s.caption}>Use somente dados fictícios. A sessão fica nesta aba e não é salva no navegador.</Text><ConnectVersionFooter/></View></View></ScrollView>;
}
function PendingNavigationNotice({host}:{host:NonNullable<ReturnType<App['recent']['snapshot']>['host']>}){const v=useSyncExternalStore(host.subscribe,host.snapshot,host.snapshot);return v.sending||v.pending.length?<Text accessibilityRole="alert" style={[s.error,{padding:14}]}>{v.sending?'Aguarde o envio para trocar de conversa ou sair.':'Confira o envio pendente antes de trocar de conversa ou sair.'}</Text>:null;}
export function ConnectedWebJourney({succession,app,navigation,recording=null,images=null,experiencePreview=false,signupReturn=false}:{succession?:{token:string;clear:()=>void};signupReturn?:boolean;experiencePreview?:boolean;app:App;navigation:ReturnType<typeof createConnectedNavigation>;recording?:ReturnType<typeof createWebRecordingHost>|null;images?:NormalConversationImages|null}){
 const {width}=useWindowDimensions(),wide=width>=1100;
 const admin = useMembershipAdminEntry(app.membershipAdmin);
  const factor = useFactorChallenge(app.secondFactor);
  const auth=useSyncExternalStore(app.auth.subscribe,app.auth.snapshot,app.auth.snapshot);
 const gate=useSyncExternalStore(app.gate.subscribe,app.gate.snapshot,app.gate.snapshot);
 const members=useSyncExternalStore(app.members.subscribe,app.members.snapshot,app.members.snapshot);
 const recent=useSyncExternalStore(app.recent.subscribe,app.recent.snapshot,app.recent.snapshot);
 const registration=useSyncExternalStore(app.registration.subscribe,app.registration.snapshot,app.registration.snapshot);
 const route=useSyncExternalStore(navigation.subscribe,navigation.snapshot,navigation.snapshot);
 const bound=navigation.bind(),screen=route.screen;
 const [entry, setEntry] = useState<{sessionKey:string; stage:'area'|'choose'|'staff-companies'}|null>(null);
 const adminMenu=useSessionAdminMenu(app.auth.currentLease()?.sessionKey);
 const [navigationIssue,setNavigationIssue]=useState<'text'|'audio'|'image'|null>(null);
 const [guard]=useState(()=>createDraftExitGuard({current:()=>{const host=app.recent.snapshot().host,owner=app.auth.currentLease();return host&&owner?{host,owner}:null;},save:host=>app.recent.retainDraft(host as NonNullable<typeof recent.host>),subscribe:fn=>{const stops=[app.auth.subscribe(fn),app.recent.subscribe(fn)];return()=>stops.forEach(stop=>stop());}}));
 const prompt=useSyncExternalStore(guard.subscribe,guard.snapshot,guard.snapshot);
 useEffect(()=>()=>guard.dispose(),[guard]);
 const observed=useRef<ReturnType<typeof createMessageSeenBinding>['observer']|null>(null);
 const seenScope=app.messageSeenEnabled?app.recent.captureSeenScope():null;
 const visibilityFactory=useMemo(()=>seenScope?(viewport:()=>View|null)=>{const binding=createMessageSeenBinding({...seenScope,enabled:true,allowed:()=>{const host=app.recent.snapshot().host;return seenScope.current()!==null&&webReadingAllowed(document)&&!(host&&images?.blocksNavigation(host))&&!(host&&recording&&recordingBlocksNavigation(recording.bind(host).snapshot()));},viewport,now:()=>Math.floor(performance.now()),schedule});observed.current=binding.observer;return binding.observer;}:undefined,[app,seenScope,recording,images]);
 useEffect(()=>{const invalidate=()=>observed.current?.invalidate();document.addEventListener('focusin',invalidate);document.addEventListener('focusout',invalidate);window.addEventListener('resize',invalidate);return()=>{document.removeEventListener('focusin',invalidate);document.removeEventListener('focusout',invalidate);window.removeEventListener('resize',invalidate);};},[]);

 const navigate=(action:()=>void|boolean, destination:'area'|'choose'|'staff-companies'='area')=>{
  if(!bound.current())return;
  const v=app.recent.snapshot().host?.snapshot();
  if(v&&(v.sending||v.pending.length)){setNavigationIssue('text');return;}
  const host=app.recent.snapshot().host,media=host&&recording?recording.bind(host).snapshot():null;
  if(host&&images?.blocksNavigation(host)){setNavigationIssue('image');return;}
  if(recordingBlocksNavigation(media)){setNavigationIssue('audio');return;}
  setNavigationIssue(null);
  guard.request(()=>{
    if(!bound.current())return;
    const owner=app.auth.currentLease();
    if(action()===false)return;
    if(experiencePreview && owner && app.auth.currentLease()===owner)setEntry({sessionKey:owner.sessionKey,stage:destination});
  });
 };
 const hasPrivateRoute=()=>['chat','opening','unavailable'].includes(app.recent.snapshot().route);
 const go=(next:ConnectedScreen)=>navigate(()=>{
  if(next==='teams'&&!hasPrivateRoute()){
   const member=soleTeamMember(app.members.snapshot());
   if(member&&bound.company('team',member.companyId)){if(member.role==='manager')void app.members.loadTeam(member.companyId);return;}
  }
  if(next==='conversations'&&!hasPrivateRoute()){
   const patientRoute=openPatientDefault(app.members);
   if(patientRoute){bound.go(patientRoute);return;}
  }
  if(!bound.go(next))return;
  // Retire private media/context before showing another area. Mere tab changes
  // outside a conversation do not trigger a redundant membership reload.
  if(hasPrivateRoute())void app.recent.back();
 });
 // false can mean a superseded read, not a lost company. The inbox owns its
 // loading/error/retry state; keep it while its current context is still valid.
 const loadInbox=(co:string,query='',unread?:boolean)=>app.members.loadInbox(co,query,unread).then(ok=>ok||app.members.snapshot().inboxCompany===co);
 const openInbox=(companyId:string)=>navigate(()=>{
  if(!app.members.snapshot().members.some(m=>m.companyId===companyId&&(m.role==='staff'||m.role==='manager')&&m.state==='active'))return;
  if(!bound.company('inbox',companyId))return;
  const destination=navigation.snapshot();
  const current=()=>bound.current()&&navigation.snapshot()===destination;
  const load=()=>{if(current())void loadInbox(companyId).then(ok=>{if(!ok&&current())bound.company('company',companyId);});};
  if(hasPrivateRoute())void app.recent.back().then(ok=>{if(ok)load();else if(current())bound.company('company',companyId);});else load();
 });
 const openTeam=(companyId:string)=>navigate(()=>{
  const member=app.members.snapshot().members.find(m=>m.companyId===companyId&&(m.role==='manager'||m.role==='staff')&&m.state==='active');
  if(member&&bound.company('team',companyId)&&member.role==='manager')void app.members.loadTeam(companyId);
 });
 const openCompany=(companyId:string)=>navigate(()=>{
  if(app.members.snapshot().members.some(m=>m.companyId===companyId))bound.company('company',companyId);
 });
 const openPatient=(companyId:string)=>navigate(()=>{
  const state=app.members.snapshot();
  if(!ownChatMembership(state.members,companyId,state.memberCursor)||!bound.go('conversations'))return false;
  return app.members.selectPatient(companyId);
 });
 const back=()=>navigate(()=>{leaveConnectedConversation(navigation,()=>app.recent.back(),loadInbox,app.members.snapshot().inboxQuery,app.members.snapshot().inboxOnlyUnread===true);});
 const logout=()=>navigate(()=>{void app.recent.signOut();});
 useEffect(()=>{const prevent=(e:BeforeUnloadEvent)=>{const host=app.recent.snapshot().host,v=host?.snapshot(),media=host&&recording?recording.bind(host).snapshot():null;const audioPending=media?.available&&(media.hasReview||media.draft&&media.draft.phase!=='idle');if(v&&(v.draft||v.sending||v.pending.length)||audioPending){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',prevent);return()=>window.removeEventListener('beforeunload',prevent);},[app,recording]);
  if(factor)return <MembershipFactorView busy={auth.status!=='signed-out'} cancel={()=>{void app.auth.signOut();}}
    confirm={async code=>{if(await app.auth.verifyCode(code)) navigation.go('settings');}}/>;
  if(auth.status==='authenticated' && gate.ready && admin.open && app.membershipAdmin)return <MembershipAdminSurface entry={app.membershipAdmin}/>;
 if(auth.status!=='authenticated')return <MembershipInviteSurface host={app.invites}>{['signup','forgot-password','reset-password'].includes(registration.stage)?<PendingRegistrationHostView host={app.registration} connectedPending/>:<Login app={app} signupReturn={signupReturn} onCreateAccount={()=>app.registration.bind().onStage('signup')} onForgotPassword={()=>app.registration.bind().onStage('forgot-password')}/>}</MembershipInviteSurface>;
  if(!gate.ready){
    const registrationPage=app.companyRegistryEnabled?<CompanyRegistryRegistrationView app={app}/>:<PendingRegistrationHostView host={app.registration} connectedPending/>;
    const session=app.auth.currentLease();
    const pending=(open?:()=>void)=>session&&auth.status==='authenticated'?<PendingAccountView onPlatformAdmin={open} key={session.sessionKey} user={session.userId} store={returnSettings} signOut={()=>{void app.auth.signOut();}}>{registrationPage}</PendingAccountView>:registrationPage;
    return <MembershipInviteSurface host={app.invites}>{session?.membershipAdmin&&app.membershipAdmin&&app.moderationEnabled?
      <PendingOperatorMenu key={session.sessionKey} membership={app.membershipAdmin} adminRpc={session.membershipAdmin} rpc={session.feedback} createId={()=>crypto.randomUUID()}>{pending}</PendingOperatorMenu>:pending()}</MembershipInviteSurface>;
  }
 const userId=app.auth.currentLease()?.userId;
 const session = app.auth.currentLease();
 if(succession&&session?.membershipAdmin)return <SuccessionReview key={session.sessionKey} rpc={session.membershipAdmin} token={succession.token} close={succession.clear} logout={logout}/>;
 const platformAdmin=!!session && (admin.available || adminMenu.confirmed);
 const canSwitchRole=experiencePreview && !!session && hasAlternativeRole(session.userId,members,platformAdmin);
 const switchRole=()=>navigate(()=>!!session && app.auth.currentLease()===session &&
   hasAlternativeRole(session.userId,app.members.snapshot(),platformAdmin) && leaveRoleArea(app,navigation,bound,route),'choose');
 const roleNavigation=experiencePreview && session ? {
   onAdminStatus:adminMenu.onAdminStatus,
   exitAdmin:canSwitchRole?switchRole:undefined,
 } : undefined;
 const switchAction=canSwitchRole?<View style={{alignItems:'flex-start'}}><Button label="Trocar papel"
   quiet onPress={switchRole}/></View>:null;
 if (experiencePreview && session && (entry?.sessionKey !== session.sessionKey || entry.stage !== 'area')) {
   const landing = (actions: FeedbackMenuActions, ready: boolean) => <ExperienceEntry key={session.sessionKey}
     staffSelection={entry?.sessionKey===session.sessionKey && entry.stage==='staff-companies'}
     requireChoice={entry?.sessionKey===session.sessionKey && entry.stage!=='area'}
     accountId={session.userId} directory={members} adminReady={ready} onAdmin={actions.onPlatformAdmin}
     onCompanies={()=>go('companies')} onLink={()=>go('search')} onSettings={()=>go('settings')}
     onChat={openPatient} onInbox={openInbox} onTeam={openTeam}
     onMore={()=>{void app.members.moreMemberships();}} onRetry={()=>{void app.members.reload();}}/>;
   const hasMenu = session.feedback || (app.moderationEnabled && session.membershipAdmin);
   return <MembershipInviteSurface host={app.invites}>{hasMenu
     ? <FeedbackAccountMenu key={session.sessionKey} rpc={session.feedback} roleNavigation={roleNavigation}
         adminRpc={app.moderationEnabled?session.membershipAdmin:undefined} membership={app.membershipAdmin}
         createId={()=>crypto.randomUUID()}>{landing}</FeedbackAccountMenu>
     : landing({onPlatformAdmin:admin.available?()=>app.membershipAdmin?.begin():undefined},!admin.checking)}
   </MembershipInviteSurface>;
 }
 const profile=registration.profile,name=profile?.kind==='profile'?profile.name:'Sua conta';
 const roles=[...new Set(members.members.filter(m=>m.state==='active').map(m=>m.role==='manager'?'Gestor':m.role==='staff'?'Funcionário':'Cliente'))].join(' · ');
 const hasTeam=members.members.some(m=>(m.role==='manager'||m.role==='staff')&&m.state==='active');
 const chatting=screen==='conversations'||screen==='inbox';
 const chat=chatting&&['chat','opening','unavailable'].includes(recent.route),currentHost=recent.host;
 const currentCompany = screen === 'inbox' ? members.inboxCompany
   : screen === 'conversations' ? members.context?.companyId : screen === 'company' || screen === 'team' ? route.companyId : null;
 const contextRole = screen === 'team'||screen === 'inbox' ? (members.members.some(m=>m.companyId===currentCompany&&m.role==='manager'&&m.state==='active')?'manager':'staff')
   : screen === 'conversations' ? 'patient' : undefined;
 const activeMember = members.stage === 'ready' && currentCompany
   ? members.members.find(member => member.state === 'active' && member.companyId === currentCompany
       && (!contextRole || member.role === contextRole))
   : undefined;
 const list=<View style={[s.sidebar,wide?{width:'34%',minWidth:292,maxWidth:410}:{flex:1}]}><MembershipHostView host={app.members} connected
   onBack={screen==='inbox' && members.staffCompanies!=='directory-v1' ? ()=>go('conversations') : undefined}
   screen={screen==='inbox'?'inbox':'conversations'} showSessionAction={false} requestNavigation={navigate} onOpenInbox={openInbox}/></View>;
 const conversation=<View style={s.conversation}>{recent.route==='chat'&&currentHost?<RecentConversationView authorDirectory={app.members} key={members.scopeKey+':'+members.context?.conversationId} host={currentHost} visibilityFactory={visibilityFactory} ownMessageStatuses={app.recent.ownMessageStatusesFor(currentHost)} audioPlaybackEnabled={app.audioPlaybackEnabled} audioPlaybackFactory={app.recent.audioPlaybackFor(currentHost)} companyInfo={images?.companyFor(currentHost,members.members,members.context)} imageMessageFactory={images?.readerFor(currentHost)} messageRemoval={app.recent.messageRemovalFor(currentHost)} identityKind={recent.heading?.identityKind} title={recent.heading?.title} subtitle={recent.heading?.subtitle} currentUserId={auth.userId??undefined} connected renderComposer={images||recording?.supported()?controls=>images?<NormalImageComposer images={images} host={currentHost} controls={controls} renderText={recording?.supported()?action=><ScopedAudioComposer recording={recording} conversation={currentHost} permissionContext="web" controls={controls} attachmentAction={action}/>:undefined}/>:<ScopedAudioComposer recording={recording!} conversation={currentHost} permissionContext="web" controls={controls}/>:undefined} audioComposer={recording?(recording.supported()?null:<Text style={s.caption}>Gravação de áudio indisponível neste navegador ou conexão.</Text>):undefined} hasNewMessages={recent.hasNewMessages} exitPrompt={prompt} onBack={back}/>:<View style={{flex:1}}><Notice busy={recent.route==='opening'||recent.recovering}>{recent.route==='opening'?'Abrindo conversa…':recent.recovering?'Reconectando…':recent.route==='unavailable'?'Não foi possível abrir esta conversa.':screen==='inbox'?'Selecione uma conversa':'Selecione uma empresa'}</Notice>{recent.route==='unavailable'?<View style={{alignItems:'center',padding:20}}><Button label="Voltar às conversas" quiet onPress={back}/></View>:null}</View>}</View>;
 let content:React.ReactNode;
 if(chatting)content=<View style={s.workspace}>{(wide||!chat)&&list}{(wide||chat)&&conversation}</View>;
 else if(screen==='changes')content=<WebContentPanel title="O que mudou" back="Minha conta" onBack={()=>go('settings')}>
   <div className="connect-changes"><ReleaseNotesView/></div>
 </WebContentPanel>;
 else if(screen==='settings'||screen==='about'){const lease=app.auth.currentLease();const account=(actions:FeedbackMenuActions)=><>{screen==='settings'&&switchAction}<WebAccount {...actions} verified={profile?.kind==='profile'&&profile.verified===true} privacy={<><AccountExit key={'exit-'+lease?.sessionKey} rpc={lease?.membershipAdmin} onExit={logout}/><CompanyNameSettings key={lease?.sessionKey} host={app.members} members={members.members} busy={members.busy}/>{userId?<ReturnConfirmationSetting key={userId} user={userId} store={returnSettings}/>:null}</>} onMembershipAdmin={!app.moderationEnabled&&!lease?.feedback&&admin.available?()=>{app.membershipAdmin?.begin();}:undefined} cache={app.cache} name={name} roles={roles} about={screen==='about'} audioEnabled={app.audioPlaybackEnabled} registryEnabled={app.companyRegistryEnabled} onCompanies={()=>go('companies')} onRegistration={()=>go('company-registration')} onChanges={()=>go('changes')} onAbout={()=>go('about')} onBack={()=>go('settings')} onLogout={logout}/></>;content=(lease?.feedback||(app.moderationEnabled&&lease?.membershipAdmin))&&screen==='settings'?<FeedbackAccountMenu key={lease.sessionKey} rpc={lease.feedback} roleNavigation={roleNavigation} adminRpc={app.moderationEnabled?lease.membershipAdmin:undefined} membership={app.membershipAdmin} createId={()=>crypto.randomUUID()}>{account}</FeedbackAccountMenu>:account({});}
 else if(screen==='company-registration')content=<WebContentPanel title="Cadastro da empresa" description="Confira os dados antes de concluir. A consulta não comprova titularidade.">{app.companyRegistryEnabled?<CompanyRegistryRegistrationView key="company-registry-panel" app={app} onOpenCompanies={()=>go('companies')}/>:<Notice>Consulta indisponível nesta versão.</Notice>}</WebContentPanel>;
 else if(screen==='company')content=<section className="connect-content-panel"><ConnectedCompanyView memberCursor={members.memberCursor} key={route.companyId} patientDefault={members.patientDefault} onSetDefault={()=>!!route.companyId&&bound.current()&&app.members.setPatientDefault(route.companyId)} members={members.members.filter(m=>m.companyId===route.companyId)} onBack={()=>go('companies')} onChat={()=>{if(route.companyId)openPatient(route.companyId);}} onInbox={()=>{if(route.companyId)openInbox(route.companyId);}} onTeam={()=>{if(route.companyId)openTeam(route.companyId);}} onInviteStaff={app.invites?()=>{if(route.companyId)app.invites?.openIssuer(route.companyId,'staff');}:undefined} onInviteClient={app.invites?()=>{if(route.companyId)app.invites?.openIssuer(route.companyId,'patient');}:undefined} onManageStaffInvites={app.invites?()=>{if(route.companyId)app.invites?.openManagement(route.companyId,'staff');}:undefined} onManageClientInvites={app.invites?()=>{if(route.companyId)app.invites?.openManagement(route.companyId,'patient');}:undefined}/></section>;
 else content=<section className="connect-content-panel"><MembershipHostView host={app.members} connected teamCompanyId={route.companyId}
    pendingRegistration={app.companyRegistryEnabled&&registration.companies.some(c=>c.state==='pending'&&c.representation==='unconfirmed')}
    onRegisterCompany={app.companyRegistryEnabled?()=>go('company-registration'):undefined}
    onInviteStaff={app.invites ? id=>{if(bound.current()&&route.companyId===id)app.invites?.openIssuer(id,'staff');} : undefined}
    screen={screen==='team'&&!hasTeam?'companies':screen==='teams'&&!hasTeam?'companies':screen as 'companies'|'search'|'team'|'teams'} showSessionAction={false} requestNavigation={navigate} onOpenCompany={openCompany} onOpenSearch={()=>go('search')} onOpenTeam={openTeam} onOpenInbox={openInbox} onBack={()=>go(screen==='team'?'teams':'companies')} onMembershipChanged={()=>go('companies')}/></section>;
 if (chatting || screen==='team') content=<>{switchAction}{experiencePreview && screen==='inbox' &&
   members.staffCompanies==='directory-v1' && members.members.filter(m=>m.role==='staff'&&m.state==='active').length>1 &&
   <View style={s.companyBar}><Button label="Trocar empresa de atendimento" quiet
     onPress={()=>navigate(()=>leaveRoleArea(app,navigation,bound,route),'staff-companies')}/></View>}{content}</>;
 if(width<760 && screen==='companies')content=<><ConnectedAppBar title="ResiCheck Connect" brand accountName={name} onSettings={()=>go('settings')}/>{content}</>;
 content=<MembershipInviteSurface host={app.invites} allowEntry={screen==='companies'?'inline':screen==='search'} onDone={()=>go('companies')}>{content}</MembershipInviteSurface>;
 return <ConnectWebShell screen={screen} canManage={hasTeam} clientsOnly={hasTeam&&!members.members.some(m=>m.role==='patient'&&m.state==='active')} canChat={hasTeam||members.members.some(m=>m.state==='active'&&m.role==='patient'&&!!m.conversationId)} registryEnabled={app.companyRegistryEnabled} name={name} companyName={activeMember?.name} companyRole={activeMember && contextRole} onNavigate={(next:WebDestination)=>go(next)}><View style={{flex:1,minHeight:0,minWidth:0}}>{navigationIssue==='text'&&recent.host&&<PendingNavigationNotice host={recent.host}/>}{navigationIssue==='image'&&<Text accessibilityRole="alert" style={[s.error,{padding:14}]}>Conclua ou descarte a imagem antes de sair desta conversa.</Text>}{navigationIssue==='audio'&&recent.host&&<Text accessibilityRole="alert" style={[s.error,{padding:14}]}>Conclua ou descarte o áudio antes de sair desta conversa.</Text>}{content}</View></ConnectWebShell>;
}
/** Code-only candidate entry: default remains OFF; no URL/storage switch. */
type InviteTab=NonNullable<ReturnType<typeof createInviteTab>>;
function InviteTabActions({tabs,host}:{tabs:InviteTab;host:NonNullable<App['invites']>}){
 const view=useSyncExternalStore(tabs.subscribe,tabs.snapshot,tabs.snapshot);
 const {stage}=useSyncExternalStore(host.subscribe,host.snapshot,host.snapshot);
 const panel=(hint:string,action:string,run:()=>void,cancel=false)=>
  <View style={{padding:12,gap:6,backgroundColor:'#E5F1E8'}}>
   <Text accessibilityLiveRegion="polite" style={{color:'#153D31'}}>{hint}</Text>
   <Button label={action} onPress={run}/>
   {cancel&&<Button quiet label="Cancelar transferência" onPress={tabs.cancel}/>}
  </View>;
 if(view.step==='sent')return panel('Volte à aba conectada para conferir a empresa e aceitar o convite.','Fechar aviso',tabs.cancel);
 if(view.step==='failed')return panel('Não foi possível transferir. Reabra o convite ou use o link recebido.','Fechar aviso',tabs.cancel);
 if(stage==='waiting-login'){
  if(view.step==='offer')return panel('Confira se o código é igual ao da sua aba conectada. Só o convite será enviado.',
    'Enviar para a aba '+view.label,()=>{void tabs.send(view);},true);
  return <Text style={{padding:12,color:'#153D31'}}>Já entrou em outra aba? Nela, abra Empresas → Tenho um convite → Receber de outra aba. Depois volte aqui.</Text>;
 }
 if(view.step==='received')return panel('Confira o convite nesta conta antes de aceitar.','Conferir convite recebido',tabs.review,true);
 if(view.step==='waiting')return panel('Aba '+view.label+' · Volte ao link recebido e escolha este código em até 90 segundos.','Cancelar transferência',tabs.cancel);
 if(stage==='entry')return panel('Abriu o link em outra aba deste navegador?','Receber de outra aba',tabs.receive);
 return null;
}
export function createConnectWebRoot(companyRegistryMode?:'candidate-worker-check'|'candidate-on-demand-check',audioMode?:'candidate-scoped-playback'|'candidate-scoped-chat',companyCorrections?:'candidate-own-company',messageRemovalMode:'candidate-selection-v1'|undefined='candidate-selection-v1',membershipLinkMode?:'candidate-secret-v1',companyPreviewMode?:'candidate-preview-v1',imageMode?:'candidate-private-v1',membershipAdmin?:'totp-v1',feedback?:'internal-v1',moderation?:'internal-v1',experiencePreview=false,staffCompanies?:'directory-v1'){
 if(staffCompanies!==undefined&&(!experiencePreview||staffCompanies!=='directory-v1'))throw Error('Staff directory configuration unavailable');
 if(imageMode!==undefined&&(imageMode!=='candidate-private-v1'||!messageRemovalMode))throw Error('Images unavailable');
 if(membershipLinkMode!==undefined&&membershipLinkMode!=='candidate-secret-v1')throw Error('Invitations unavailable');
 if(messageRemovalMode!==undefined&&messageRemovalMode!=='candidate-selection-v1')throw Error('Web configuration unavailable');
 if(companyPreviewMode!==undefined&&(companyPreviewMode!=='candidate-preview-v1'||companyRegistryMode!=='candidate-on-demand-check'))throw Error('Web preview configuration unavailable');
 if(companyCorrections!==undefined&&(companyCorrections!=='candidate-own-company'||companyRegistryMode===undefined))throw Error('Web correction configuration unavailable');
 if(companyRegistryMode!==undefined&&companyRegistryMode!=='candidate-worker-check'&&companyRegistryMode!=='candidate-on-demand-check')throw Error('Web registration configuration unavailable');
 if(audioMode!==undefined&&!['candidate-scoped-playback','candidate-scoped-chat'].includes(audioMode))throw Error('Web audio configuration unavailable');
 return function ConnectWeb(){
 const [tabs,setTabs]=useState<InviteTab|null>(null);
 const [signupReturn,setSignupReturn]=useState(false);
 const [succession,setSuccession]=useState('');
 const [app,setApp]=useState<App|null>(null),[failed,setFailed]=useState(false),[covered,setCovered]=useState(false),[lifecycle,setLifecycle]=useState<ReturnType<typeof bindBrowserLifecycle>|null>(null);
 const [navigation,setNavigation]=useState<ReturnType<typeof createConnectedNavigation>|null>(null);
 const [images,setImages]=useState<NormalConversationImages|null>(null);
 const [recording,setRecording]=useState<ReturnType<typeof createWebRecordingHost>|null>(null);
 useEffect(()=>{
  const cleanReturn=()=>{try{if(takeSignupReturn(window))setSignupReturn(true);}catch{setFailed(true);}};
  window.addEventListener('hashchange',cleanReturn);
  window.addEventListener('pageshow',cleanReturn);
  return ()=>{window.removeEventListener('hashchange',cleanReturn);window.removeEventListener('pageshow',cleanReturn);};
 },[]);
 useEffect(()=>{document.title='ResiCheck Connect · Testes';let owned:App|null=null,alive=true,life:ReturnType<typeof bindBrowserLifecycle>|null=null;const abort=new AbortController();let teardown=()=>{};try{
 const invitation=membershipLinkMode&&/^https:\/\/connect\.resicheck\.com\.br\/#sucessao=([a-f0-9]{64})$/.exec(window.location.href);
 if(invitation){window.history.replaceState(null,'','/');setSuccession(invitation[1]!);}
 else if(takeSignupReturn(window))setSignupReturn(true);}catch{setFailed(true);return;}let incomingInvite=membershipLinkMode?takeWebMembershipInvite(window,'https://connect.resicheck.com.br'):null;
 void fetch('/connect-public-config.json',{cache:'no-store',credentials:'omit',signal:abort.signal}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(raw=>{if(!alive)return;const config=connectedMembershipManagementConfig(raw),foreground=()=>document.visibilityState==='visible'&&document.hasFocus()&&life?.isCovered()!==true,options={staffCompanies,patientStore:returnSettings,membershipAdmin,feedback,moderation,...(imageMode?{images:{protocol:'private-v1' as const,digest:webImageDigest}}:{}),...(companyPreviewMode?{companyRegistryPreview:companyPreviewMode}:{}),...(membershipLinkMode?{membershipLinks:{protocol:'secret-v1' as const,origin:'https://connect.resicheck.com.br',share:async(url:string)=>{if(typeof navigator.share==='function')await navigator.share({url});else if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(url);else throw Error('Sharing unavailable');}}}:{}),...(messageRemovalMode?{messageRemoval:'selection-v1' as const}:{}),messageSeen:'observed-v1' as const,messageReceipts:'observed-v1' as const,cacheStore:webConversationCache(),...(companyCorrections?{companyRegistryCorrections:companyCorrections}:{}),...(companyRegistryMode?{companyRegistry:companyRegistryMode==='candidate-on-demand-check'?'on-demand-v1' as const:'worker-check' as const}:{}),publicConfig:config,fetch,createId:()=>crypto.randomUUID(),now:Date.now,schedule,timeoutMs:15000,textSend:'basic-manual' as const,inboxFeatures:{recent:true,search:true,unread:true}};owned=audioMode?createConnectedWebAudioCandidate({...options,foreground,mode:'scoped-candidate'}):createApp({...options,audioHistory:'placeholder-only'});const captured=owned;if(incomingInvite)captured.invites?.openUrl(incomingInvite);
 const handoff=membershipLinkMode&&captured.invites&&window.location.origin==='https://connect.resicheck.com.br'
   ?createInviteTab({host:captured.invites,initial:incomingInvite,lease:()=>captured.auth.currentLease(),subscribe:captured.auth.subscribe}):null;
 incomingInvite=null;setTabs(handoff);
 const nav=createConnectedNavigation(captured.auth);const media=createWebRecordingHost({recent:captured.recent,foreground,createId:()=>crypto.randomUUID(),now:Date.now,schedule,timeoutMs:15000,sendEnabled:audioMode==='candidate-scoped-chat'});const imageOwner=imageMode?createNormalConversationImages({cache:captured.cache,recent:captured.recent,foreground,createPort:current=>createWebLocalImage(current,true),createResource:createWebReceivedImage,createThumbnail:createWebThumbnail,digest:webImageDigest,createId:()=>crypto.randomUUID(),schedule,now:Date.now,timeoutMs:15000}):null;const retain=()=>media.permissionGuard.retainDomain()||imageOwner?.reviews.pickerGuard.retainDomain()===true;let stopGuard=()=>{};const tick=setInterval(()=>media.tick(),150);teardown=()=>{handoff?.dispose();stopGuard();clearInterval(tick);imageOwner?.dispose();media.dispose();nav.dispose();};const adapter={suspend(){imageOwner?.foregroundChanged();media.foregroundChanged();if(!retain())captured.suspend();},resume(){captured.resume();media.foregroundChanged();imageOwner?.foregroundChanged();},dispose(){teardown();return captured.dispose();}};life=bindBrowserLifecycle({document,window,app:adapter,cover:setCovered,requireConfirmation:()=>requireConfirmation(returnSettings,captured.auth.currentLease()?.userId)});const guardChanged=()=>{if(life?.isCovered()&&!retain())captured.suspend();};const guardStops=[media.permissionGuard.subscribe(guardChanged),...(imageOwner?[imageOwner.reviews.pickerGuard.subscribe(guardChanged)]:[])];stopGuard=()=>{for(const stop of guardStops)stop();};setNavigation(nav);setApp(owned);setRecording(media);setImages(imageOwner);setLifecycle(life);}).catch(()=>{teardown();if(owned)void owned.dispose();if(alive)setFailed(true);});
 return()=>{alive=false;abort.abort();if(life)life.dispose();else{teardown();if(owned)void owned.dispose();}};},[]);
 return <SafeAreaProvider><View style={s.page}>
  {!covered&&!failed&&tabs&&app?.invites&&<InviteTabActions tabs={tabs} host={app.invites}/>}
  {covered?<View style={s.cover}><Brand/><Text style={s.emptyTitle}>Sua conversa está protegida</Text><Text style={s.body}>Continue quando estiver pronto.</Text><Button label={lifecycle?.isClosed()?'Entrar novamente':'Continuar'} onPress={()=>{if(lifecycle?.isClosed())window.location.reload();else lifecycle?.resume();}}/></View>:failed?<Notice>Não foi possível carregar o Connect. Atualize a página para tentar novamente.</Notice>:app&&navigation?<ConnectedWebJourney succession={succession?{token:succession,clear:()=>setSuccession('')}:undefined} signupReturn={signupReturn} experiencePreview={experiencePreview} app={app} navigation={navigation} recording={recording} images={images}/>:<Notice busy>Abrindo Connect…</Notice>}</View></SafeAreaProvider>;
 };
}
export default createConnectWebRoot();
const s=StyleSheet.create({
 page:{flex:1,minHeight:0,backgroundColor:'#EDF2ED'},workspace:{flex:1,minHeight:0,flexDirection:'row',width:'100%',maxWidth:1600,alignSelf:'center',backgroundColor:'#FFF'},sidebar:{minHeight:0,borderRightWidth:1,borderColor:'#DFE6DF',backgroundColor:'#FFF'},sidebarHeader:{padding:20,gap:12,backgroundColor:'#F0F6F0'},brand:{flexDirection:'row',alignItems:'center',gap:12},logo:{height:42,width:42},brandName:{fontSize:22,fontWeight:'700',color:'#153D31'},brandLight:{fontWeight:'400'},caption:{fontSize:13,lineHeight:20,color:'#647269'},body:{fontSize:16,lineHeight:25,color:'#52675A'},eyebrow:{fontSize:12,letterSpacing:2,color:'#52675A',marginTop:40},conversation:{flex:1,minWidth:0,backgroundColor:'#F6F8F3'},center:{flex:1,padding:32,gap:22,justifyContent:'center',alignItems:'center'},emptyTitle:{fontSize:25,lineHeight:34,color:'#153D31',textAlign:'center',maxWidth:500},button:{minHeight:46,paddingHorizontal:20,paddingVertical:12,borderRadius:12,backgroundColor:'#17644B',alignItems:'center',justifyContent:'center'},buttonText:{fontSize:16,fontWeight:'600',color:'#FFF'},quiet:{backgroundColor:'#E5F1E8'},quietText:{color:'#17644B'},companyBar:{padding:12,gap:8,borderBottomWidth:1,borderColor:'#DFE6DF'},companyName:{fontSize:15,color:'#153D31',paddingHorizontal:8},testFooter:{fontSize:12,color:'#647269',padding:14,borderTopWidth:1,borderColor:'#DFE6DF'},loginPage:{flexGrow:1,flexDirection:'row',flexWrap:'wrap',backgroundColor:'#F6F8F3'},loginIntro:{flexGrow:1,flexBasis:380,padding:40,justifyContent:'center',gap:24,backgroundColor:'#E5F1E8'},heroTitle:{fontSize:46,lineHeight:54,fontWeight:'600',color:'#153D31',maxWidth:540},heroBody:{fontSize:19,lineHeight:29,color:'#52675A',maxWidth:400},loginPanel:{flexGrow:1,flexBasis:400,padding:32,justifyContent:'center',alignItems:'center'},loginForm:{width:'100%',maxWidth:400,gap:14},formTitle:{fontSize:30,lineHeight:38,fontWeight:'600',color:'#153D31'},label:{fontSize:14,fontWeight:'600',color:'#153D31',marginTop:10},input:{minHeight:50,padding:14,borderRadius:12,borderWidth:1,borderColor:'#CCD8CE',backgroundColor:'#FFF',fontSize:16,color:'#1D2D26'},error:{fontSize:14,lineHeight:22,color:'#9B392E'},cover:{flex:1,alignItems:'center',justifyContent:'center',gap:24,padding:32},pending:{flex:1,padding:20,gap:20}
});
