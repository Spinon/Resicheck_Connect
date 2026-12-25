import {TeamChat} from './TeamChat.tsx';
import {InviteEntryAction} from './MembershipInviteSurface.tsx';
import {companySearchKey} from '../../../packages/chat-client/src/company-search-key.ts';
import {ownChatMembership} from './own-chat-membership.ts';
import {ConversationIdentity} from './ConversationIdentity.tsx';
import {AudioBusy} from './AudioControls.tsx';
import {subscribeWindowAttention} from './window-attention-events.ts';
import {filterUnreadInbox} from './inbox-unread-filter.ts';
import {createIdleInboxUpdate,createInboxFreshness} from './inbox-freshness.ts';
import type {StaffConversation} from '../../../packages/chat-client/src/membership-directory.ts';
import {ConnectIcon} from './ConnectIcon.tsx';
import React,{useCallback,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';import {AccessibilityInfo,AppState,FlatList,Keyboard,KeyboardAvoidingView,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';import type {createMembershipHost} from './membership-host.ts';
import {MediaWindow,MediaWindowHost} from './MediaWindow.tsx';
type Host=ReturnType<typeof createMembershipHost>;
import {staffRequestPolicy} from './staff-request-policy.ts';
const notices={'read-unavailable':'Não foi possível atualizar as não lidas. Atualize a lista.','read-uncertain':'Não foi possível confirmar a marcação. Atualize a lista.',unavailable:'Não foi possível atualizar. Tente novamente.',uncertain:'A confirmação não chegou. Atualize seus vínculos antes de tentar novamente.',updated:'Vínculos atualizados.', 'invalid-query':'Digite pelo menos dois caracteres para buscar.',capacity:'Esta lista está cheia. Refine sua busca.','staff-request-blocked':'A solicitação de funcionário não foi enviada. Confira seus vínculos atuais e a orientação da empresa.'};
function Button({label,text,onPress,disabled=false}:{label:string;text?:string;onPress:()=>void;disabled?:boolean}){return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.button,disabled&&{opacity:.5}]}><Text style={s.buttonText}>{text??label}</Text></Pressable>;}
export type MembershipScreen='companies'|'search'|'team'|'inbox'|'conversations'|'teams';
type Props={host:Host;readOnly?:boolean;connected?:boolean;screen?:MembershipScreen;teamCompanyId?:string|null;onOpenSearch?:()=>void;onRegisterCompany?:()=>void;pendingRegistration?:boolean;onInviteStaff?:(id:string)=>void;onOpenCompany?:(companyId:string)=>void;onOpenTeam?:(companyId:string)=>void;onOpenInbox?:(companyId:string)=>void;onMembershipChanged?:()=>void;onBack?:()=>void;showSessionAction?:boolean;requestNavigation?:(action:()=>void)=>void};
export function MembershipHostView({host,readOnly=false,connected=false,screen,teamCompanyId,onOpenSearch,onRegisterCompany,pendingRegistration,onInviteStaff,onOpenCompany,onOpenTeam,onOpenInbox,onMembershipChanged,onBack,showSessionAction=true,requestNavigation}:Props){
 if(typeof readOnly!=='boolean'||typeof connected!=='boolean'||typeof showSessionAction!=='boolean'||screen!==undefined&&!['companies','search','team','inbox','conversations','teams'].includes(screen))throw Error('Membership view unavailable');
 return <MediaWindowHost><MembershipContent key={(readOnly?'read-only':'standard')+':'+(screen??'legacy')} {...{host,readOnly,connected,screen,teamCompanyId,onOpenSearch,onRegisterCompany,pendingRegistration,onInviteStaff,onOpenCompany,onOpenTeam,onOpenInbox,onMembershipChanged,onBack,showSessionAction,requestNavigation}}/></MediaWindowHost>;
}
type Staff=ReturnType<Host['snapshot']>['staff'][number];
type Confirmation=Readonly<{host:Host;scopeKey:number;company:string;companyName:string;target:Staff;intent:NonNullable<ReturnType<Host['bindRevokeConfirmation']>>}>;
function MembershipContent({host,readOnly,connected,screen,teamCompanyId,onOpenSearch,onRegisterCompany,pendingRegistration,onInviteStaff,onOpenCompany,onOpenTeam,onOpenInbox,onMembershipChanged,onBack,showSessionAction,requestNavigation}:Props&{readOnly:boolean;connected:boolean;showSessionAction:boolean}){
 const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 async function changed(action:Promise<boolean>){if(await action&&mounted.current)onMembershipChanged?.();}
 const listScreen=screen==='companies'||screen==='conversations'||screen==='teams';
 const companies=screen===undefined||listScreen,search=screen===undefined||screen==='search',team=screen===undefined||screen==='team',inbox=screen===undefined||screen==='inbox';
 const v=useSyncExternalStore(host.subscribe,host.snapshot,host.snapshot);
 const manager = !readOnly && team && v.stage === 'ready'
   && (teamCompanyId === undefined || teamCompanyId === v.managedCompany)
   ? v.members.find(m => m.companyId === v.managedCompany && m.role === 'manager' && m.state === 'active')
   : undefined;
 const refreshTeam=screen==='team'&&!readOnly&&teamCompanyId&&v.stage==='ready'&&
   v.members.some(m=>m.companyId===teamCompanyId&&m.state==='active'&&m.role==='manager')
   ? ()=>{if(!v.busy&&host.snapshot().scopeKey===v.scopeKey)void host.loadTeam(teamCompanyId);} : undefined;
 const [filter,setFilter] = useState('');
 const query = screen === 'companies' ? companySearchKey(filter.trim()) : '';
 const onlyService=screen==='conversations'&&v.members.some(m=>m.state==='active'&&m.role!=='patient')&&!v.members.some(m=>m.state==='active'&&m.role==='patient');
 const visibleMembers=v.members.filter(m=>screen==='conversations'?m.state==='active'&&(m.role==='manager'||m.role==='staff'||m.role==='patient'&&!!ownChatMembership(v.members,m.companyId,v.memberCursor)):screen==='teams'?(m.role==='staff'||m.role==='manager')&&m.state==='active':!query || [m.name,m.legalName].some(name=>name&&companySearchKey(name).includes(query)));
 const cancelSearch=readOnly?null:host.bindSearchCancellation(v);
 const [confirmation,setConfirmation]=useState<Confirmation|null>(null),owned=useRef<Confirmation|null>(null),heading=useRef<React.ComponentRef<typeof Text>>(null);
 const live=!readOnly&&confirmation!==null&&confirmation.host===host&&v.stage==='ready'&&!v.busy&&v.scopeKey===confirmation.scopeKey
   &&manager?.companyId===confirmation.company&&v.staff.some(row=>row===confirmation.target&&row.state==='active');
 function close(captured:Confirmation|null){if(!captured||owned.current!==captured)return;captured.intent.cancel();owned.current=null;setConfirmation(null);}
 function openRevoke(target:Staff){
   if(readOnly)return;Keyboard.dismiss();if(host.snapshot()!==v||!manager)return;
   const intent=host.bindRevokeConfirmation(target.userId);if(!intent)return;
   if(host.snapshot()!==v){intent.cancel();return;}
   owned.current?.intent.cancel();
   const captured=Object.freeze({host,scopeKey:v.scopeKey,company:manager.companyId,companyName:manager.name,target,intent});
   owned.current=captured;setConfirmation(captured);
 }
 function confirm(captured:Confirmation|null){if(readOnly||!captured||owned.current!==captured)return;owned.current=null;setConfirmation(null);void changed(captured.intent.confirm());}
 useLayoutEffect(()=>{if(confirmation&&!live)close(confirmation);},[confirmation,live]);
 useEffect(()=>()=>{owned.current?.intent.cancel();owned.current=null;},[]);
 const workspace=screen==='team'?manager:undefined;
 const employee=screen==='team'&&!readOnly&&connected&&v.stage==='ready'&&!refreshTeam
  ? v.members.find(m=>m.companyId===teamCompanyId&&m.role==='staff'&&m.state==='active'):undefined;
 const [internal,openInternal]=useState<string|null>(null);
 const area=connected&&!readOnly&&workspace?v.scopeKey+':'+workspace.companyId:null;
 useEffect(()=>{if(area!==internal)openInternal(null);},[area]);
 if(employee)return <TeamChat key={v.scopeKey+':staff:'+employee.companyId} host={host} company={employee.companyId}
   title={'Equipe · Funcionário · '+employee.name} onClose={()=>onBack?.()}/>;
 if(area&&workspace&&area===internal)return <TeamChat key={area} host={host} company={workspace.companyId}
   title={'Equipe · Gestor · '+workspace.name} onClose={()=>openInternal(null)}/>;
 return <><KeyboardAvoidingView style={s.page} behavior={Platform.OS==='web'?'height':'padding'}>
 {screen&&!listScreen&&!(screen==='inbox'&&Platform.OS==='web')&&<View style={s.header}>{onBack&&<Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={onBack} style={s.iconButton}><ConnectIcon name="back" color="#006B52"/></Pressable>}<View style={s.headerLabels}>
   <Text accessibilityRole="header" style={s.headerTitle}>{screen==='search'?'Vincular empresa':screen==='team'?'Equipe':'Clientes'}</Text>
 </View>
 {refreshTeam&&manager&&<Pressable accessibilityRole="button" accessibilityLabel="Atualizar equipe" disabled={v.busy} onPress={refreshTeam} style={[s.iconButton,v.busy&&s.disabled]}><ConnectIcon name="refresh" color="#006B52"/></Pressable>}
 </View>}
   {screen==='team' && manager && <View style={staffStyles.workspace}>
     <ConversationIdentity kind="company" name={manager.name} size={54}/>
     <View style={s.rowText}>
       <Text style={s.subtitle} numberOfLines={2} accessibilityLabel={'Gestor · '+manager.name}>{manager.name}</Text>
       <Text style={s.caption}>Gestor</Text>
     </View>
   </View>}
 {area&&<Pressable accessibilityRole="button" accessibilityLabel="Conversar com a equipe" onPress={()=>openInternal(area)}
   style={{minHeight:46,alignItems:'center',justifyContent:'center',backgroundColor:'#e7f4ef'}}>
   <Text style={{color:'#006348',fontWeight:'700',fontSize:16}}>Conversar com a equipe</Text></Pressable>}
 {screen==='inbox'?<InboxPanel backToCompanies={Platform.OS==='web'?onBack:undefined} host={host} readOnly={readOnly} connected={connected} showSessionAction={showSessionAction} requestNavigation={requestNavigation}/>:<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
 {screen==='team'&&manager&&onInviteStaff&&<Pressable accessibilityRole="button" accessibilityLabel="Convidar funcionário" disabled={v.busy} onPress={()=>onInviteStaff(manager.companyId)} style={[s.footer,v.busy&&s.disabled]}><ConnectIcon name="plus" color="#006B52"/><Text style={s.footerText}>Convidar funcionário</Text></Pressable>}
 {companies&&<View style={s.intro}><View style={s.titleRow}><Text accessibilityRole="header" style={[screen==='conversations'?s.choiceTitle:s.title,{flex:1}]}>{screen==='conversations'?(onlyService?'Clientes':'Conversas'):screen==='teams'?'Sua equipe':'Empresas'}</Text><Pressable accessibilityRole="button" accessibilityLabel={screen==='conversations'?'Atualizar conversas':'Atualizar meus vínculos'} accessibilityState={{disabled:v.busy}} disabled={v.busy} onPress={()=>{void host.reload();}} style={[s.iconButton,v.busy&&s.disabled]}><ConnectIcon name="refresh" color="#006B52"/></Pressable></View><Text style={s.body}>{screen==='conversations'?(onlyService?'Escolha a empresa para atender seus clientes.':'Selecione a empresa.'):screen==='teams'?'Selecione a empresa para conversar com a equipe.':readOnly?'Seus vínculos com as empresas.':'Escolha uma empresa para ver seus acessos.'}</Text></View>}
 {v.notice&&<Text accessibilityLiveRegion="polite" style={s.notice}>{notices[v.notice]}</Text>}
 {v.stage==='registration'?<Text style={s.body}>Conclua o cadastro antes de consultar vínculos. Sua conta não recebeu acesso a uma empresa.</Text>:v.stage==='paused'?<Text>Tela protegida</Text>:v.stage==='signed-out'?<Text>Entre para continuar.</Text>:<>
 {v.busy&&screen!=='search'&&<AudioBusy label={inbox&&v.inboxQuery?'Buscando clientes…':'Atualizando…'}/>}
 
 {v.stage==='ready'&&<>
 {companies&&<>
 {screen==='companies' && v.members.length>1 && <View style={s.inboxSearchRow}>
   <View style={s.searchGlyph}><ConnectIcon name="search" size={21}/></View>
   <TextInput accessibilityLabel="Filtrar minhas empresas" placeholder="Buscar empresa" placeholderTextColor="#52675A"
     value={filter} onChangeText={setFilter} autoCorrect={false} maxLength={100} style={s.inboxSearchInput}/>
   {filter!=='' && <Pressable accessibilityRole="button" accessibilityLabel="Limpar filtro de empresas" style={s.iconButton}
     onPress={()=>setFilter('')}><Text style={s.clearSearch}>×</Text></Pressable>}
 </View>}
 {!!query && !visibleMembers.length && <Text accessibilityLiveRegion="polite" style={s.body}>
   {v.memberCursor?'Nenhuma das empresas carregadas corresponde à busca.':'Nenhuma empresa encontrada.'}
 </Text>}
 {screen!=='conversations'&&screen!=='teams'&&v.staffEmployerFailed&&v.staffEmployer?.state==='unknown'&&<Text accessibilityLiveRegion="polite" style={s.body}>{readOnly?'Não foi possível conferir seu vínculo de funcionário. Atualize seus vínculos para tentar novamente.':'Não foi possível conferir seu vínculo de funcionário. Atualize seus vínculos antes de solicitar.'}</Text>}
 {v.staffEmployer?.state==='active'&&!v.staffEmployer.companyAvailable&&<Text accessibilityLiveRegion="polite" style={s.body}>{'Vínculo de funcionário em empresa indisponível: '+v.staffEmployer.name+'. Esse vínculo continua ativo.'}</Text>}
 {!v.busy&&(screen==='conversations'?visibleMembers.length===0&&<Text accessibilityLiveRegion="polite" style={s.body}>{v.memberCursor?'Carregue mais empresas para encontrar suas conversas.':'Ainda não há conversas disponíveis. Consulte Empresas.'}</Text>:v.members.length===0&&<Text style={s.body}>{pendingRegistration&&screen==='companies'?'Seu pedido de cadastro está salvo. A empresa só aparece nesta lista depois da conclusão.':'Você ainda não tem vínculos nesta lista.'}</Text>)}
 <View style={screen==='conversations'?s.conversationChoices:s.rows}>{visibleMembers.map(m=>{
 const role=m.role==='patient'?'Cliente':m.role==='staff'?'Funcionário':'Gestor';
 const canOpen=m.state==='active'&&(m.role==='patient'?(screen==='companies'&&onOpenCompany?!!m.conversationId:!!ownChatMembership(v.members,m.companyId,v.memberCursor)):m.role==='staff'||!readOnly&&m.role==='manager');
 const duplicate=m.legalName&&v.members.some(other=>other.companyId!==m.companyId&&other.name===m.name);
 const label=screen==='conversations'?(m.role!=='patient'?'Abrir conversas de ':'Abrir conversa com ')+m.name:screen==='companies'&&onOpenCompany?'Abrir empresa '+m.name:m.role==='patient'?'Selecionar meu contexto em '+m.name:screen==='teams'?'Abrir equipe de '+m.name+' como '+role:m.role==='staff'?'Ver atendimentos de '+m.name:'Gerenciar equipe de '+m.name;
 const open=()=>{if(screen==='conversations'){const current=host.snapshot();if(current.stage!=='ready'||current.busy||current.scopeKey!==v.scopeKey||!current.members.includes(m))return;}if(screen==='companies'&&onOpenCompany){onOpenCompany(m.companyId);return;}if(m.role==='patient'){const action=()=>{host.selectPatient(m.companyId);};if(requestNavigation)requestNavigation(action);else action();}else if(screen==='conversations'||m.role==='staff'&&screen!=='teams'){if(onOpenInbox)onOpenInbox(m.companyId);else void host.loadInbox(m.companyId);}else if(!readOnly){if(onOpenTeam)onOpenTeam(m.companyId);else void host.loadTeam(m.companyId);}};
 const conversationChoice = screen === 'conversations';
 const selected = conversationChoice && m.role === 'patient' && v.context?.kind === 'patient'
   && v.context.companyId === m.companyId && v.context.conversationId === m.conversationId;
 const preferred = m.role==='patient' && v.patientDefault===m.companyId && !!ownChatMembership(v.members,m.companyId,v.memberCursor);
 const stateLabel = m.state === 'active' ? 'Vínculo ativo' : m.state === 'pending' ? 'Aguardando aprovação' : 'Revogado';
 const contents = <>
   <ConversationIdentity kind="company" name={m.name} size={48}/>
   <View style={s.rowText}>
     <Text testID={screen==='companies'?'membership-company-name':undefined} numberOfLines={1} accessibilityLabel={m.name} style={s.choiceName}>{m.name}</Text>
     {duplicate&&<Text style={s.caption}>{m.legalName}</Text>}
     <Text style={s.caption}>{conversationChoice ? (m.role !== 'patient' ? role+' · Clientes' : 'Conversa com a equipe') : role}{preferred ? ' · Empresa padrão' : ''}</Text>
   </View>
   {!conversationChoice && m.state!=='active' && <Text style={s.membershipState}>{stateLabel}</Text>}
   {canOpen && <ConnectIcon name={selected ? "check" : "arrow"} color="#476656" size={17}/>}
 </>;
 return canOpen?<Pressable testID={screen==='companies'?'membership-company-choice':undefined} key={m.companyId+':'+m.role} accessibilityRole="button" accessibilityLabel={duplicate?label+', '+m.legalName:label} accessibilityHint={preferred?'Empresa padrão':stateLabel} accessibilityState={{disabled:v.busy,selected}} disabled={v.busy} onPress={open} style={[s.conversationChoice,(selected||screen==='companies'&&preferred)&&inboxRowStyles.selected,v.busy&&s.disabled]}>{contents}</Pressable>:<View key={m.companyId+':'+m.role} style={s.conversationChoice}>{contents}</View>;
 })}</View>
 {v.memberCursor&&<Button label={screen==='conversations'?'Mais empresas':'Carregar mais vínculos'} disabled={v.busy} onPress={()=>{void host.moreMemberships();}}/>}
 </>}
 {!readOnly&&search&&<><Search key={v.scopeKey} host={host} disabled={v.busy} showHeading={screen===undefined}/>
 {v.searchState==='loading'&&v.busy&&<View style={{gap:12}}><View testID="membership-search-progress"><AudioBusy label="Buscando empresas…"/></View>{cancelSearch&&<Button label="Cancelar busca" onPress={()=>{cancelSearch.cancel();}}/>}</View>}
 {v.searchState==='completed'&&!v.busy&&v.results.length===0&&!v.searchCursor&&!v.notice&&<Text testID="membership-search-empty" accessibilityLiveRegion="polite" style={s.body}>Nenhuma empresa encontrada na última busca. Confira o nome e tente novamente.</Text>}
 {v.results.map(c=>{const staff=staffRequestPolicy(v.members,v.memberCursor!==null||(v.staffCompanies==='directory-v1'&&!v.directoryLoaded),c.companyId,v.staffEmployer,v.staffCompanies);return <View key={c.companyId} style={s.card}><Text style={s.subtitle}>{c.name}</Text>{c.legalName&&<Text style={s.body}>{c.legalName}</Text>}<Text style={s.body}>{c.address}{'\n'}{c.phone}</Text><Button text="Vincular como cliente" label={'Vincular como cliente a '+c.name+(c.legalName?', '+c.legalName:'')} disabled={v.busy} onPress={()=>{void changed(host.linkPatient(c.companyId));}}/>{staff.message&&<Text style={s.body}>{staff.message}</Text>}<Button text="Solicitar como funcionário" label={'Solicitar como funcionário a '+c.name+(c.legalName?', '+c.legalName:'')} disabled={v.busy||!staff.allowed} onPress={()=>{void changed(host.requestStaff(c.companyId));}}/></View>;})}
 {v.searchCursor&&<Button label="Mais empresas encontradas" disabled={v.busy} onPress={()=>{void host.moreSearch();}}/>}
 </>}
 {refreshTeam&&!manager&&!v.busy&&<Button label="Atualizar equipe" onPress={refreshTeam}/>}
 {manager&&<>
   {screen==='team' && v.staff.length>0 && <Text accessibilityRole="header" style={s.subtitle}>Funcionários</Text>}
   {screen===undefined&&<Text accessibilityRole="header" style={s.subtitle}>{manager.name}</Text>}{v.staff.length===0&&!v.busy&&<Text style={s.body}>Nenhum vínculo de funcionário nesta página.</Text>}{v.staff.map(p=><View key={p.userId} style={staffStyles.row}>
   <View style={staffStyles.identity}><ConversationIdentity kind="person" name={p.displayName} size={46}/>
     <View style={staffStyles.caption}><Text style={s.rowTitle}>{p.displayName}</Text>
       <Text style={[s.caption,p.state==='pending'&&staffStyles.pending]}>{p.state==='pending'?'Pedido pendente':p.state==='active'?'Ativo':'Revogado'}</Text></View></View>
   {p.state!=='revoked'&&<Pressable accessibilityRole="button" accessibilityLabel={(p.state==='pending'?'Aprovar vínculo de ':'Revogar acesso de ')+p.displayName}
     disabled={v.busy} accessibilityState={{disabled:v.busy}} style={({pressed})=>[staffStyles.action,(pressed||v.busy)&&{opacity:.65}]}
     onPress={()=>{if(p.state==='pending'){void changed(host.approveStaff(p.userId));}else if(p.state==='active')openRevoke(p);}}>
     <Text style={[staffStyles.actionText,p.state==='active'&&staffStyles.revoke]}>{p.state==='pending'?'Aprovar vínculo':'Revogar acesso'}</Text></Pressable>}
 </View>)}{v.staffCursor&&<Button label="Mais funcionários" disabled={v.busy} onPress={()=>{void host.moreTeam();}}/>}</>}
 {inbox&&v.inboxCompany&&<><Text accessibilityRole="header" style={s.subtitle}>{v.members.find(m=>m.companyId===v.inboxCompany)?.name??'Atendimentos autorizados'}</Text>{v.inboxSearchEnabled&&<InboxSearch key={v.scopeKey+':'+v.inboxCompany} host={host} scopeKey={v.scopeKey} companyId={v.inboxCompany} initialQuery={v.inboxQuery} blocked={v.busy&&v.inboxSearchState!=='loading'} cancel={host.bindInboxSearchCancellation?.(v)??null}/>}
 {v.inboxSearchState==='invalid'&&<Text accessibilityLiveRegion="polite" style={s.caption}>Use de 2 a 80 caracteres.</Text>}
 {v.inboxSearchState==='failed'&&<Text accessibilityLiveRegion="polite" style={s.caption}>{v.inboxQuery?'Não foi possível buscar. Tente novamente.':'Não foi possível atualizar. Tente novamente.'}</Text>}
 {v.inbox.length===0&&!v.busy&&(v.inboxSearchState==='completed'||!v.inboxSearchEnabled)&&<Text accessibilityLiveRegion="polite" style={s.body}>{v.inboxQuery?'Nenhum cliente encontrado.':'Ainda não há conversas nesta empresa.'}</Text>}<View>{v.inbox.map(c=>{const intent=readOnly?null:host.bindInboxReadIntent?.(c);return <InboxConversationRow key={c.conversationId} row={c} disabled={v.busy} onPress={()=>{const action=()=>{host.selectConversation(c.conversationId);};if(requestNavigation)requestNavigation(action);else action();}} onMarkRead={intent?()=>{void intent.confirm();}:undefined}/>;})}</View>{v.inboxCursor&&<Button label="Mais atendimentos" disabled={v.busy} onPress={()=>{void host.moreInbox();}}/>}</>}
 {screen===undefined&&v.context&&<View style={s.card} testID="membership-selected-context"><Text style={s.subtitle}>Contexto selecionado</Text><Text style={s.body}>{v.context.companyName}</Text></View>}
 </>}
 {showSessionAction&&<Button label={connected?'Sair':'Encerrar sessão local'} onPress={()=>{Keyboard.dismiss();void host.signOut();}}/>}
 </>}
 </ScrollView>}
 {!readOnly&&v.stage==='ready'&&((screen==='companies'&&onOpenSearch)||(screen==='search'&&onRegisterCompany))&&<View style={s.companyActions}>
  {screen==='companies'&&onOpenSearch&&<>
   <Pressable accessibilityRole="button" accessibilityLabel="Vincular empresa" accessibilityState={{disabled:v.busy}} disabled={v.busy} onPress={onOpenSearch} style={[s.footer,v.busy&&s.disabled]}><ConnectIcon name="plus" color="#006B52"/><Text style={s.footerText}>Vincular empresa</Text></Pressable>
   <InviteEntryAction/>
  </>}
  {onRegisterCompany&&<Pressable accessibilityRole="button" accessibilityLabel={pendingRegistration?'Retomar cadastro da empresa':'Cadastrar empresa'} disabled={v.busy} onPress={onRegisterCompany} style={[s.footer,v.busy&&s.disabled]}><ConnectIcon name="plus" color="#006B52"/><Text style={s.footerText}>{pendingRegistration?'Retomar cadastro da empresa':'Cadastrar empresa'}</Text></Pressable>}
 </View>}
 </KeyboardAvoidingView>
 {!readOnly&&<MediaWindow priority={30} visible={live} onClose={()=>close(confirmation)} onShow={()=>{if(heading.current&&Platform.OS!=='web')AccessibilityInfo.sendAccessibilityEvent(heading.current,'focus');}}>
   <View style={s.confirmOverlay}><View style={s.confirmCard} accessibilityViewIsModal>
     <ScrollView style={{flexShrink:1}} contentContainerStyle={{gap:14,paddingBottom:8}} keyboardShouldPersistTaps="handled">
     <Text ref={heading} accessibilityRole="header" style={s.title}>Revogar acesso?</Text>
     {live&&<><Text style={s.subtitle}>{confirmation.target.displayName}</Text><Text style={s.body}>{confirmation.companyName}</Text></>}
     <Text style={s.body}>O funcionário perderá o acesso desta empresa.</Text>
     <Button label="Cancelar revogação" onPress={()=>close(confirmation)}/>
     <Button label="Confirmar revogação" onPress={()=>confirm(confirmation)}/>
     </ScrollView>
   </View></View>
 </MediaWindow>}</>;
}
const staffStyles=StyleSheet.create({
 workspace:{flexDirection:'row',alignItems:'center',gap:14,padding:20,backgroundColor:'#E0F6EE'},
 pending:{color:'#855310',fontWeight:'600'},
 row:{maxWidth:820,width:'100%',minHeight:76,paddingVertical:12,alignItems:'center',flexDirection:'row',flexWrap:'wrap',gap:8,borderBottomWidth:1,borderColor:'#D9E0DC'},
 identity:{flexGrow:1,flexBasis:160,flexDirection:'row',gap:11,alignItems:'center'},caption:{minWidth:0,flex:1},
 action:{minHeight:44,justifyContent:'center',alignSelf:'center',paddingHorizontal:6},actionText:{fontWeight:'600',fontSize:14,color:'#175E45'},revoke:{color:'#87483F'},
});
function Search({host,disabled,showHeading=true}:{host:Host;disabled:boolean;showHeading?:boolean}){const [query,setQuery]=useState('');return <View style={{gap:12}}>{showHeading&&<Text accessibilityRole="header" style={s.subtitle}>Vincular a outra empresa</Text>}<TextInput accessibilityLabel="Buscar empresa" placeholder="Nome fantasia ou razão social" value={query} onChangeText={setQuery} style={s.input} autoCorrect={false}/><Button label="Buscar empresas" disabled={disabled} onPress={()=>{Keyboard.dismiss();void host.search(query);}}/></View>;}
const s=StyleSheet.create({inboxFilters:{flexDirection:'row',flexWrap:'wrap',gap:8},inboxFilter:{minHeight:44,paddingHorizontal:16,paddingVertical:8,borderRadius:22,justifyContent:'center'},inboxFilterSelected:{backgroundColor:'#006B52'},inboxFilterText:{fontSize:16,lineHeight:24,color:'#006B52'},inboxFilterSelectedText:{color:'white',fontWeight:'600'},inboxIdentity:{flex:1,flexDirection:'row',alignItems:'center',gap:10},inboxCompanyHeading:{flexDirection:'row',justifyContent:'flex-end',alignItems:'center',gap:10},activityDot:{position:'absolute',right:6,top:6,width:10,height:10,borderRadius:5,backgroundColor:'#006B52'},inboxPage:{flex:1,minHeight:0},inboxTop:{paddingHorizontal:20,paddingTop:14,paddingBottom:8,gap:10},inboxList:{flex:1,minHeight:0},inboxContent:{paddingHorizontal:20,paddingBottom:24},inboxEmpty:{paddingVertical:24,gap:16},inboxFooter:{paddingVertical:12,gap:10},searchGlyph:{paddingHorizontal:13},inboxSearchRow:{flexDirection:'row',alignItems:'center',minHeight:48,borderRadius:14,backgroundColor:'#EFF4F2'},inboxSearchInput:{flex:1,minWidth:0,minHeight:48,paddingVertical:10,fontSize:17,lineHeight:24,color:'#122E29'},clearSearch:{fontSize:24,lineHeight:32,color:'#435E51'},choiceTitle:{fontSize:24,lineHeight:32,fontWeight:'700',color:'#122E29'},conversationChoices:{gap:0},conversationChoice:{minHeight:76,paddingVertical:12,paddingHorizontal:2,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#DCE6DE'},choiceAvatar:{width:48,height:48,borderRadius:24,backgroundColor:'#E4EDE5',alignItems:'center',justifyContent:'center'},choiceInitial:{fontSize:22,color:'#435E51'},choiceName:{fontSize:18,lineHeight:25,fontWeight:'700',color:'#122E29'},
 confirmOverlay:{flex:1,justifyContent:'center',padding:20,backgroundColor:'#142C2470'},confirmCard:{maxHeight:'95%',padding:20,gap:14,borderRadius:16,backgroundColor:'#F5F9F6'},
 page:{flex:1,backgroundColor:'#FFFFFF'},content:{padding:20,gap:16,paddingBottom:24},titleRow:{flexDirection:'row',alignItems:'center',gap:8},intro:{gap:4,paddingTop:0,paddingBottom:6},title:{fontSize:30,lineHeight:38,fontWeight:'700',letterSpacing:-.8,color:'#122E29'},subtitle:{fontSize:20,lineHeight:28,fontWeight:'600',color:'#122E29'},body:{fontSize:16,lineHeight:24,color:'#435E51'},caption:{fontSize:14,lineHeight:22,color:'#59665F'},notice:{fontSize:16,lineHeight:24,color:'#6B461E'},
 membershipState:{maxWidth:"32%",textAlign:"right",fontSize:12,lineHeight:18,color:"#52675A"},rows:{gap:0},row:{minHeight:96,paddingVertical:14,paddingHorizontal:16,borderRadius:12,backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#DCE6DF',flexDirection:'row',alignItems:'center',gap:12},rowText:{flex:1,minWidth:0,gap:4},rowTitle:{fontSize:18,lineHeight:26,fontWeight:'600',color:'#122E29'},avatar:{width:48,height:48,borderRadius:24,backgroundColor:'#D9EDDF',alignItems:'center',justifyContent:'center'},avatarText:{fontSize:22,fontWeight:'600',color:'#006B52'},chevron:{width:9,height:9,borderRightWidth:2,borderTopWidth:2,borderColor:'#006B52',transform:[{rotate:'45deg'}],margin:10},
 card:{padding:16,gap:10,borderRadius:12,borderWidth:1,borderColor:'#DCE8DE',backgroundColor:'white'},button:{minHeight:48,padding:12,borderRadius:12,justifyContent:'center',backgroundColor:'#E5F1E9'},buttonText:{fontSize:16,lineHeight:24,fontWeight:'600',color:'#006B52'},disabled:{opacity:.5},input:{minHeight:52,borderWidth:1,borderColor:'#87998E',borderRadius:12,padding:12,fontSize:18,color:'#122E29',backgroundColor:'white'},chip:{alignSelf:'flex-start',backgroundColor:'#E5F1E9',borderRadius:6,paddingHorizontal:8,paddingVertical:2},chipText:{fontSize:12,lineHeight:18,color:'#284F37',fontWeight:'600'},refreshRow:{alignSelf:'flex-start'},
 header:{minHeight:64,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12,backgroundColor:'white',borderBottomWidth:1,borderBottomColor:'#DBE3DE'},headerLabels:{flex:1,minWidth:0,paddingVertical:6},headerTitle:{fontSize:22,lineHeight:30,fontWeight:'600',color:'#122E29'},iconButton:{width:48,height:48,alignItems:'center',justifyContent:'center'},backIcon:{width:16,height:16,borderLeftWidth:2,borderBottomWidth:2,borderColor:'#006B52',transform:[{rotate:'45deg'}]},companyActions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:8,paddingHorizontal:16,paddingVertical:6,borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#DFE9E6'},
 footer:{minHeight:48,flexDirection:'row',alignItems:'center',gap:6,paddingVertical:8},footerText:{fontSize:17,lineHeight:24,fontWeight:'600',color:'#006B52'}
});

export function inboxRowSummary(row:StaffConversation,now=Date.now()){
 const message=row.latestMessage;
 if(message===undefined)return Object.freeze({preview:'',time:''});
 if(message===null)return Object.freeze({preview:'Sem mensagens',time:''});
 const date=new Date(message.acceptedAt),today=new Date(now);
 const sameDay=date.getFullYear()===today.getFullYear()&&date.getMonth()===today.getMonth()&&date.getDate()===today.getDate();
 const time=Number.isFinite(date.getTime())?(sameDay?String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0'):String(date.getDate()).padStart(2,'0')+'/'+String(date.getMonth()+1).padStart(2,'0')):'';
 return Object.freeze({preview:(message.senderRole==='staff'?'Equipe: ':'')+message.preview+(message.truncated?'…':''),time});
}
/** No photo, unread badge or activity value is fabricated when the port lacks it. */
export function InboxConversationRow({row,disabled,selected=false,onPress,onMarkRead}:{row:StaffConversation;selected?:boolean;disabled:boolean;onPress:()=>void;onMarkRead?:()=>void}){
 const summary=inboxRowSummary(row),count=Number.isSafeInteger(row.unreadCount)&&row.unreadCount!>0?row.unreadCount!:0;
 const unreadLabel=count===1?'1 mensagem não lida':count>1?count+' mensagens não lidas':'';
 const team=row.staffSummary;
 const tie=team?.leaders?'Empate entre '+team.leaders.join(', ')+(team.tied!>team.leaders.length?' e mais '+(team.tied!-team.leaders.length):''):'Empate';
 const principal=team?'Mais respostas · '+(team.principal??tie)+' ('+team.count+')':row.staffNoReply?'Sem resposta da equipe':'';
 const last=team?'Última resposta · '+team.last:'';
 const [markAction,setMarkAction]=useState<(()=>void)|null>(null);
 const options=()=>{if(!disabled&&onMarkRead)setMarkAction(()=>onMarkRead);};
 return <View><Pressable accessibilityRole="button" accessibilityLabel={['Selecionar atendimento de '+row.displayName,unreadLabel].filter(Boolean).join(', ')} accessibilityHint={[summary.preview,summary.time,principal,last,onMarkRead?'Mantenha pressionado para opções':''].filter(Boolean).join('. ')} accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress} onLongPress={onMarkRead?options:undefined} accessibilityActions={onMarkRead?[{name:'longpress',label:'Opções da conversa'}]:undefined} onAccessibilityAction={onMarkRead?event=>{if(event.nativeEvent.actionName==='longpress')options();}:undefined} style={[inboxRowStyles.row,selected&&inboxRowStyles.selected,disabled&&inboxRowStyles.disabled]}>
  <ConversationIdentity kind="person" name={row.displayName} size={48}/>
  <View style={inboxRowStyles.content}>
    <Text numberOfLines={1} accessibilityLabel={row.displayName} style={[inboxRowStyles.name,count>0&&inboxRowStyles.unreadName]}>{row.displayName}</Text>
    {summary.preview!==''&&<Text numberOfLines={1} ellipsizeMode="tail" style={inboxRowStyles.preview}>{summary.preview}</Text>}
    {!!principal&&<Text style={s.caption}>{principal}</Text>}{!!last&&<Text style={s.caption}>{last}</Text>}
  </View>
  <View style={inboxRowStyles.meta}>
    {summary.time!==''&&<Text style={inboxRowStyles.time}>{summary.time}</Text>}
    {count>0&&<View style={inboxRowStyles.badge}><Text accessible={false} style={inboxRowStyles.badgeText}>{count>99?'99+':String(count)}</Text></View>}
  </View>
 </Pressable>{markAction&&<View style={{gap:8,padding:8}}><Button label="Marcar conversa como lida" text="Marcar como lida" disabled={disabled} onPress={()=>{const action=markAction;setMarkAction(null);action();}}/><Button label="Cancelar marcação de leitura" text="Cancelar" onPress={()=>setMarkAction(null)}/></View>}</View>;
}
const inboxRowStyles=StyleSheet.create({selected:{backgroundColor:'#DDF6EE',borderRadius:14,marginHorizontal:-10,paddingHorizontal:12,borderBottomWidth:0},unreadName:{fontWeight:"700"},meta:{alignItems:"flex-end",flexShrink:0,gap:3},badge:{minWidth:24,minHeight:24,borderRadius:12,paddingHorizontal:6,alignItems:'center',justifyContent:'center',backgroundColor:'#006B52'},badgeText:{fontSize:13,lineHeight:18,color:'white',fontWeight:'600'},row:{minHeight:76,paddingVertical:12,paddingHorizontal:2,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#DCE6DE'},disabled:{opacity:.5},avatar:{width:48,height:48,borderRadius:24,backgroundColor:'#E4EDE5',alignItems:'center',justifyContent:'center'},initial:{fontSize:22,color:'#435E51'},content:{flex:1,minWidth:0,gap:4},heading:{flexDirection:'row',alignItems:'baseline',gap:8},name:{minWidth:0,fontSize:17,lineHeight:25,fontWeight:'600',color:'#122E29'},time:{fontSize:13,lineHeight:18,color:'#59665F'},preview:{fontSize:16,lineHeight:22,color:'#435E51'}});

export function InboxSearch({host,scopeKey,companyId,initialQuery,cancel,blocked=false,onFocusChange,requestNavigation}:{requestNavigation?:(action:()=>void)=>void;onFocusChange?:(focused:boolean)=>void;host:Host;scopeKey:number;companyId:string;initialQuery:string;cancel:{cancel:()=>boolean}|null;blocked?:boolean}){
 const [query,setQuery]=useState(initialQuery),value=useRef(initialQuery),dirty=useRef(false),revision=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const stopScheduled=useCallback(()=>{revision.current++;if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}},[]);
 const current=useCallback(()=>{const v=host.snapshot();return v.scopeKey===scopeKey&&v.inboxCompany===companyId&&v.stage==='ready'&&(!v.context||!!requestNavigation)&&(!v.busy||v.inboxSearchState==='loading');},[host,scopeKey,companyId,requestNavigation]);
 const perform=useCallback((text:string,dismiss=false)=>{stopScheduled();if(blocked||!current())return;dirty.current=false;if(dismiss)Keyboard.dismiss();const action=()=>{if(current())void host.searchInbox(text);};if(requestNavigation)requestNavigation(action);else action();},[host,blocked,current,stopScheduled,requestNavigation]);
 useEffect(()=>{
  stopScheduled();if(!dirty.current||blocked||!current()||host.snapshot().context)return;
  const ticket=revision.current;timer.current=setTimeout(()=>{timer.current=null;if(ticket===revision.current&&value.current===query&&current())perform(query);},300);
  return stopScheduled;
 },[query,blocked,current,perform,stopScheduled]);
 useEffect(()=>()=>{dirty.current=false;stopScheduled();},[host,scopeKey,companyId,stopScheduled]);
 const changed=(next:string)=>{if(blocked||!current())return;stopScheduled();value.current=next;dirty.current=true;setQuery(next);host.bindInboxSearchCancellation?.(host.snapshot())?.cancel();};
 const clear=()=>{if(blocked||!current())return;value.current='';dirty.current=true;setQuery('');perform('');};
 const submit=()=>perform(value.current,true);
 return <View style={{gap:4}}><View style={s.inboxSearchRow}>
  <Pressable accessibilityRole="button" accessibilityLabel="Buscar clientes" accessibilityState={{disabled:blocked}} disabled={blocked} onPress={submit} style={s.iconButton}><ConnectIcon name="search" color="#435E51"/></Pressable>
  <TextInput onFocus={()=>onFocusChange?.(true)} onBlur={()=>onFocusChange?.(false)} accessibilityLabel="Buscar cliente" accessibilityHint="Busque pelo nome" placeholder="Buscar cliente" placeholderTextColor="#59665F" value={query} editable={!blocked} maxLength={80} autoCorrect={false} returnKeyType="search" onChangeText={changed} onSubmitEditing={submit} style={s.inboxSearchInput}/>
  {(query!==''||initialQuery!=='')&&<Pressable accessibilityRole="button" accessibilityLabel="Limpar busca de clientes" accessibilityState={{disabled:blocked}} disabled={blocked} onPress={clear} style={s.iconButton}><Text style={s.clearSearch}>×</Text></Pressable>}
 </View>{cancel&&<View style={{alignSelf:'flex-start'}}><Button label="Cancelar busca de clientes" text="Cancelar busca" onPress={()=>{if(!current())return;dirty.current=false;stopScheduled();cancel.cancel();}}/></View>}</View>;
}

/** The inbox owns its scrolling surface; search stays reachable during long lists. */
export function InboxPanel({host,readOnly=false,connected=false,showSessionAction=false,requestNavigation,backToCompanies}:{backToCompanies?:()=>void;host:Host;readOnly?:boolean;connected?:boolean;showSessionAction?:boolean;requestNavigation?:(action:()=>void)=>void}){
 const v=useSyncExternalStore(host.subscribe,host.snapshot,host.snapshot);
 const onlyUnread=v.inboxUnreadEnabled&&v.inboxOnlyUnread===true;
 const filterMode=useRef(onlyUnread);filterMode.current=onlyUnread;
 const unread=filterUnreadInbox(v.inbox),visibleRows=onlyUnread?unread.rows:v.inbox;
 const idleUpdate=useRef<ReturnType<typeof createIdleInboxUpdate>|null>(null),searchFocused=useRef(false),screenReader=useRef(true),windowFocused=useRef(true);
 const interactionKey=v.scopeKey+':'+v.inboxCompany+':'+v.inboxQuery;
 const interaction=useRef({key:interactionKey,touched:false});if(interaction.current.key!==interactionKey)interaction.current={key:interactionKey,touched:false};
 const interrupt=()=>{interaction.current.touched=true;idleUpdate.current?.dispose();};
 useEffect(()=>{let mounted=true;void AccessibilityInfo.isScreenReaderEnabled().then(value=>{if(mounted)screenReader.current=value;},()=>{});const listener=AccessibilityInfo.addEventListener('screenReaderChanged',value=>{screenReader.current=value;if(value)idleUpdate.current?.dispose();});return()=>{mounted=false;listener.remove();};},[]);
 const activityOwner=useRef<object|null>(null),[activity,setActivity]=useState<{owner:object;rows:readonly StaffConversation[];kind:'changed'|'unavailable'}|null>(null);
 useEffect(()=>{
  if(!connected||v.stage!=='ready'||v.busy||v.context)return;
  const ticket=host.bindInboxActivityProbe?.();if(!ticket)return;
  const owner=Object.freeze({});activityOwner.current=owner;
  const watch=createInboxFreshness({active:AppState.currentState==='active',probe:ticket.probe,changed:kind=>{if(activityOwner.current===owner){setActivity({owner,rows:v.inbox,kind});AccessibilityInfo.announceForAccessibility?.(kind==='changed'?'Há atualizações nas conversas.':'Não foi possível conferir atualizações.');if(kind==='changed'){
    idleUpdate.current?.dispose();
    idleUpdate.current=createIdleInboxUpdate({current:()=>{
     const now=host.snapshot();return Platform.OS!=='web'&&!readOnly&&!screenReader.current&&windowFocused.current&&AppState.currentState==='active'&&!searchFocused.current&&!Keyboard.isVisible()&&!interaction.current.touched&&activityOwner.current===owner&&now.stage==='ready'&&!now.busy&&!now.context&&now.scopeKey===v.scopeKey&&now.inboxCompany===v.inboxCompany&&now.inboxQuery===''&&now.inbox===v.inbox&&now.inbox.length<=10&&now.inboxSearchState==='completed'&&!filterMode.current;
    },refresh:()=>host.loadInbox(v.inboxCompany!,''),schedule:(fn,ms)=>{const timer=setTimeout(fn,ms);return()=>clearTimeout(timer);},failed:()=>{}});
   }}},schedule:(fn,ms)=>{const t=setTimeout(fn,ms);return()=>clearTimeout(t);}});
  const state=AppState.addEventListener('change',next=>{if(next!=='active')idleUpdate.current?.dispose();watch.setActive(next==='active'&&windowFocused.current);});
  const blur=subscribeWindowAttention(Platform.OS,AppState,'blur',()=>{windowFocused.current=false;idleUpdate.current?.dispose();watch.setActive(false);});
  const focus=subscribeWindowAttention(Platform.OS,AppState,'focus',()=>{windowFocused.current=true;watch.setActive(AppState.currentState==='active');});
  return()=>{activityOwner.current=null;watch.dispose();idleUpdate.current?.dispose();state.remove();blur.remove();focus.remove();};
 },[host,connected,readOnly,v.scopeKey,v.stage,v.busy,v.context,v.inboxCompany,v.inboxQuery,v.inbox,v.inboxSearchState]);
 const activityVisible=activity&&activityOwner.current===activity.owner&&activity.rows===v.inbox;
 const current=()=>{const now=host.snapshot();return filterMode.current===onlyUnread&&now.stage==='ready'&&!now.busy&&(!now.context||!!requestNavigation)&&now.scopeKey===v.scopeKey&&now.inboxCompany===v.inboxCompany&&now.inboxQuery===v.inboxQuery&&now.inboxOnlyUnread===v.inboxOnlyUnread&&now.inbox===v.inbox&&now.inboxSearchState===v.inboxSearchState;};
 const chooseFilter=(next:boolean)=>{if(!current()||!v.inboxUnreadEnabled)return;interrupt();if(host.setInboxUnreadFilter(v,next))filterMode.current=next;};
 const retry=()=>{if(!current()||!v.inboxCompany)return;idleUpdate.current?.dispose();interaction.current.touched=false;Keyboard.dismiss();const action=()=>{if(current())void host.loadInbox(v.inboxCompany!,v.inboxQuery);};if(requestNavigation)requestNavigation(action);else action();};
 const more=()=>{if(!current()||!v.inboxCursor||host.snapshot().inboxCursor!==v.inboxCursor)return;void host.moreInbox();};
 if(v.stage!=='ready'||!v.inboxCompany)return <View style={s.inboxTop}><Text accessibilityLiveRegion="polite" style={s.body}>{v.stage==='paused'?'Tela protegida':v.stage==='signed-out'?'Entre para continuar.':'Volte e selecione uma empresa para ver suas conversas.'}</Text></View>;
 const failed=v.inboxSearchState==='failed',cancelled=v.inboxSearchState==='idle',invalid=v.inboxSearchState==='invalid';
 const renderRow=({item}:{item:StaffConversation})=>{
  const intent=readOnly?null:host.bindInboxReadIntent?.(item);
  const owns=()=>current()&&host.snapshot().inbox.includes(item);
  return <InboxConversationRow row={item} selected={v.context?.kind==='staff'&&v.context.companyId===item.companyId&&v.context.conversationId===item.conversationId} disabled={v.busy} onPress={()=>{if(!owns())return;const action=()=>{if(owns())host.selectConversation(item.conversationId);};if(requestNavigation)requestNavigation(action);else action();}} onMarkRead={intent?()=>{if(owns())void intent.confirm();}:undefined}/>;
 };
 const company=v.members.find(m=>m.companyId===v.inboxCompany&&(m.role==='manager'||m.role==='staff')&&m.state==='active');
 return <View style={s.inboxPage} onTouchStart={interrupt}>
  <View style={s.inboxTop}><View style={s.inboxCompanyHeading}>
    {backToCompanies&&<Pressable accessibilityRole="button" accessibilityLabel="Trocar empresa" onPress={backToCompanies} style={s.iconButton}><ConnectIcon name="back" color="#006B52"/></Pressable>}
    {Platform.OS==='web' && <Text testID="inbox-wide-title" accessibilityRole="header" style={[s.headerTitle,{flex:1}]}>Clientes</Text>}
    <View testID="inbox-context" style={s.inboxIdentity}>
    {company && <ConversationIdentity name={company.name} kind="company"/>}
    <View style={s.rowText}><Text accessibilityRole="header" numberOfLines={2} style={s.subtitle}>{company?.name??'Conversas da empresa'}</Text>
      {company && <Text style={s.caption}>{company.role==='manager'?'Gestor':'Funcionário'} · Clientes</Text>}
    </View></View><Pressable accessibilityRole="button" accessibilityLabel="Atualizar conversas" accessibilityHint={activityVisible?'Há atualizações nas conversas.':undefined} accessibilityState={{disabled:v.busy}} disabled={v.busy} onPress={retry} style={s.iconButton}><ConnectIcon name="refresh" color="#006B52"/>{activityVisible&&<View style={s.activityDot} accessible={false}/>}</Pressable></View>
   {v.inboxSearchEnabled&&<InboxSearch requestNavigation={requestNavigation} onFocusChange={focused=>{searchFocused.current=focused;if(focused)interrupt();}} key={v.scopeKey+':'+v.inboxCompany} host={host} scopeKey={v.scopeKey} companyId={v.inboxCompany} initialQuery={v.inboxQuery} blocked={v.busy&&v.inboxSearchState!=='loading'} cancel={host.bindInboxSearchCancellation?.(v)??null}/>}

   {v.inboxUnreadEnabled&&<View style={s.inboxFilters}>{([{label:'Todas as conversas',text:'Todas',selected:!onlyUnread,value:false},{label:'Conversas não lidas',text:'Não lidas',selected:onlyUnread,value:true}] as const).map(option=><Pressable key={option.label} accessibilityRole="button" accessibilityLabel={option.label+(Platform.OS==='web'&&option.selected?', filtro ativo':'')} accessibilityState={{selected:option.selected,disabled:v.busy}} disabled={v.busy} onPress={()=>chooseFilter(option.value)} style={[s.inboxFilter,option.selected&&s.inboxFilterSelected,v.busy&&s.disabled]}><Text style={[s.inboxFilterText,option.selected&&s.inboxFilterSelectedText]}>{option.text}</Text></Pressable>)}</View>}
   {onlyUnread&&<Text accessibilityLiveRegion="polite" style={s.caption}>Não lidas nas conversas carregadas.{unread.unknown>0?' Há contagens indisponíveis; atualize para conferir.':''}</Text>}
   {v.notice&&<Text accessibilityLiveRegion="polite" style={s.notice}>{notices[v.notice]}</Text>}
   {v.busy&&<Text accessibilityLiveRegion="polite" style={s.caption}>{v.inbox.length?'Atualizando conversas.':v.inboxQuery?'Buscando clientes.':'Carregando conversas.'}</Text>}
   {!v.busy&&invalid&&<Text accessibilityLiveRegion="polite" style={s.caption}>Use de 2 a 80 caracteres para buscar um cliente.</Text>}
  </View>
  <FlatList key={v.scopeKey+':'+v.inboxCompany+':'+v.inboxQuery+':'+(onlyUnread?'unread':'all')} testID="inbox-conversation-list" onScrollBeginDrag={interrupt} onMomentumScrollBegin={interrupt} style={s.inboxList} contentContainerStyle={s.inboxContent} data={visibleRows} keyExtractor={inboxConversationKey} renderItem={renderRow} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" refreshing={v.busy&&v.inboxSearchState==='loading'} onRefresh={retry} initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7} removeClippedSubviews={false}
   ListEmptyComponent={!v.busy&&!invalid?<View style={s.inboxEmpty}>
    <Text accessibilityLiveRegion="polite" style={s.body}>{failed?(v.inboxQuery?'Não foi possível buscar clientes.':'Não foi possível carregar as conversas.'):cancelled?'A consulta foi interrompida.':onlyUnread?(unread.unknown>0?'Nenhuma não lida confirmada neste trecho. Atualize para conferir as contagens indisponíveis.':'Nenhuma conversa não lida entre as carregadas.'):v.inboxQuery?'Nenhum cliente encontrado. Tente outro nome.':'Ainda não há conversas nesta empresa.'}</Text>
    {(failed||cancelled)&&<Button label="Tentar carregar conversas novamente" text="Tentar novamente" onPress={retry}/>}
   </View>:null}
   ListFooterComponent={<View style={s.inboxFooter}>{!v.busy&&v.inbox.length>0&&(failed||cancelled)&&<><Text accessibilityLiveRegion="polite" style={s.caption}>Atualize para consultar as conversas.</Text><Button label="Tentar carregar conversas novamente" text="Tentar novamente" onPress={retry}/></>}{v.inboxCursor&&v.inboxSearchState==='completed'&&<Button label="Carregar mais conversas" text="Mais conversas" disabled={v.busy} onPress={more}/>}</View>}/>
  {showSessionAction&&<View style={s.inboxFooter}><Button label={connected?'Sair':'Encerrar sessão local'} onPress={()=>{Keyboard.dismiss();void host.signOut();}}/></View>}
 </View>;
}
const inboxConversationKey=(row:StaffConversation)=>row.conversationId;
