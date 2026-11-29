import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, BackHandler, FlatList, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text as NativeText, TextInput, View, useWindowDimensions } from 'react-native';
import type { TextProps } from 'react-native';
import type { CellRendererProps } from '@react-native/virtualized-lists';
import {MediaWindow,MediaWindowHost} from './src/MediaWindow.tsx';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ana, attendants, bruno, companies, conversationById, notificationPreview, patient, visibleConversations } from './src/demo';
import { createDemoSession } from './src/demo-session';
import { createChatScrollFollow } from './src/chat-scroll-follow.ts';
import { analyzeMessage, messageInputError, messageLimits } from '../../packages/text/src/message-text.ts';
import type { Actor, Message, Preferences } from './src/demo';

import { backTarget, matchesCompany } from './src/navigation';
import type { Screen } from './src/navigation';
const colors = { green: '#17644B', dark: '#153D31', pale: '#E5F1E8', ink: '#1D2D26', muted: '#647269', line: '#DFE6DF', background: '#F6F8F3', white: '#FFFFFF' };
const privacyNames = ['Só o aplicativo', 'Aplicativo e empresa', 'Incluir atendente', 'Incluir mensagem'];
const brandIcon = require('./assets/resicheck-icon-round.png');

function Text(props: TextProps) { return <NativeText {...props} style={[{ fontFamily: Platform.OS === 'ios' ? 'System' : Platform.OS === 'web' ? 'system-ui' : 'sans-serif' }, props.style]} />; }
function MicIcon() { return <View accessible={false} style={{ width: 24, height: 28, alignItems: 'center' }}><View style={{ position: 'absolute', top: 2, width: 7, height: 13, borderRadius: 4, backgroundColor: colors.green }} /><View style={{ position: 'absolute', top: 8, width: 15, height: 13, borderWidth: 2, borderTopWidth: 0, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, borderColor: colors.green }} /><View style={{ position: 'absolute', top: 21, width: 2, height: 4, backgroundColor: colors.green }} /><View style={{ position: 'absolute', top: 25, width: 10, height: 2, borderRadius: 1, backgroundColor: colors.green }} /></View>; }

function Button({ label, onPress, secondary = false, disabled = false }: { label: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, secondary && s.secondaryButton, disabled && s.disabled, pressed && s.pressed]}><Text style={[s.buttonText, secondary && { color: colors.green }]}>{label}</Text></Pressable>;
}
function Avatar({ label, small = false }: { label: string; small?: boolean }) { return <View style={[s.avatar, small && s.avatarSmall]}><Text style={[s.avatarText, small && { fontSize: 16 }]}>{label}</Text></View>; }
function SectionTitle({ children }: { children: React.ReactNode }) { return <Text style={s.sectionTitle}>{children}</Text>; }
function Info({ children }: { children: React.ReactNode }) { return <View style={s.info}><Text style={s.infoText}>{children}</Text></View>; }

// Decorative geometry stays responsive without constraining readable text scaling.
function AudioWaveform() {
  return <View testID="audio-demo-waveform" accessible={false} aria-hidden={true} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.audioWaveform}>
    {[6, 16, 28, 12, 24, 34, 16, 6].map((height, index) => <View key={index} style={[s.audioWaveBar, { height }]} />)}
  </View>;
}

function DemoModal({ visible, title, closeLabel, onClose, children }: {
  visible: boolean; title: string; closeLabel: string; onClose: () => void; children: React.ReactNode;
}) {
  const heading = useRef<React.ComponentRef<typeof NativeText>>(null);
  return <MediaWindow visible={visible} onClose={onClose}
    onShow={() => { if (Platform.OS !== 'web' && heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus'); }}>
    <View style={s.modalOverlay}><View accessibilityViewIsModal style={[s.modalCard, s.demoOptionsCard]}>
      <View style={s.demoOptionsHeader}>
        <NativeText ref={heading} accessibilityRole="header" style={[s.sectionTitle, { flex: 1, minWidth: 0 }]}>{title}</NativeText>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={s.iconButton}><Text style={s.link}>Fechar</Text></Pressable>
      </View>
      <ScrollView style={s.demoOptionsScroll} contentContainerStyle={s.demoOptionsContent} keyboardShouldPersistTaps="handled">{children}</ScrollView>
    </View></View>
  </MediaWindow>;
}

export default function App() { return <SafeAreaProvider><MediaWindowHost><ConnectDemo /></MediaWindowHost></SafeAreaProvider>; }
export type DemoAudioExtension={composer:(conversationId:string,close:()=>void)=>React.ReactNode;messages:(conversationId:string)=>React.ReactNode};
export type DemoImageExtension={composer:(conversationId:string,close:()=>void)=>React.ReactNode;messages:(conversationId:string)=>React.ReactNode};
export type DemoPrivacyBoundary=Readonly<{epoch:number|null;onPrepared:(epoch:number)=>boolean}>;
export function ConnectDemo({session,audioExtension,imageExtension,privacyBoundary}:{session?:ReturnType<typeof createDemoSession>;audioExtension?:DemoAudioExtension;imageExtension?:DemoImageExtension;privacyBoundary?:DemoPrivacyBoundary}={}) {
  const [demoSession] = useState(()=>session??createDemoSession());
  const state = useSyncExternalStore(demoSession.subscribe, demoSession.getSnapshot, demoSession.getSnapshot);
  const dispatch = demoSession.bindDispatch();
  const [screen, setScreen] = useState<Screen>('welcome');
  const [chatId, setChatId] = useState('horizonte-marina');
  const [name, setName] = useState('Marina');
  const [query, setQuery] = useState('');
  const [linking, setLinking] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [notice,setNotice]=useState<Readonly<{title:string;body:string}>|null>(null);
  const [preparedEpoch,setPreparedEpoch]=useState<number|null>(null);
  const acknowledgedEpoch=useRef<number|null>(null);
  const [profileOrigin, setProfileOrigin] = useState<Screen>('companies');
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [audioStage, setAudioStage] = useState<'ready' | 'recording' | 'review'>('ready');
  const [failNext, setFailNext] = useState(false);
  const [demoOptionsOpen, setDemoOptionsOpen] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const { fontScale } = useWindowDimensions();
  const compactChat = screen === 'chat' && keyboardVisible;
  // Keep an enlarged line readable and scroll the draft internally, instead of
  // consuming the entire conversation on a small screen. The text is untouched.
  const compactInputHeight = compactChat && Platform.OS !== 'web' && fontScale >= 1.5
    ? Math.ceil(20 * fontScale + 32) : undefined;
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  const demoOptionsTrigger = useRef<React.ElementRef<typeof View>>(null);
  const demoOptionsTitle = useRef<React.ElementRef<typeof NativeText>>(null);
  const optionsWereOpen = useRef(false);
  const optionsContext = useRef('');
  const messageList = useRef<FlatList<Message>>(null);
  const actor = state.actor;
  const isStaff = actor?.role === 'staff';
  const isStaffSearch = screen === 'staff-search';
  const company = companies.find(c => c.id === (isStaff ? actor.companyId : state.companyId)) ?? companies[0];
  const conversations = visibleConversations(state);
  const conversation = conversationById(state, chatId);
  const delivery = conversation ? demoSession.bindDelivery(conversation.id) : null;
  const draftText = conversation ? state.drafts[conversation.id] ?? '' : '';
  const draftAnalysis = useMemo(() => analyzeMessage(draftText), [draftText]);
  const draftError = messageInputError(draftAnalysis);
  const currentOptionsContext = `${screen}/${actor?.id ?? ''}/${company.id}/${conversation?.id ?? ''}`;
  useLayoutEffect(() => {
    setDemoOptionsOpen(false);
  }, [screen, actor?.id, company.id, conversation?.id]);
  const privateScope=`${actor?.id??''}/${actor?.role??''}/${actor?.companyId??''}/${state.companyId}/${state.activeConversationId??''}`;
  useLayoutEffect(()=>{
    // Identity/conversation changes must not inherit any previous window.
    setExitOpen(false);setDemoOptionsOpen(false);setNotice(null);
    setAttachmentOpen(false);setAudioOpen(false);
  },[privateScope]);
  useLayoutEffect(()=>{
    const epoch=privacyBoundary?.epoch??null;
    acknowledgedEpoch.current=null;setPreparedEpoch(epoch);
    setExitOpen(false);setDemoOptionsOpen(false);setNotice(null);
    // Media composers stay mounted across focus loss so an external picker
    // can settle its original capability. Their privacy gate hides previews.
  },[privacyBoundary?.epoch]);
  useLayoutEffect(()=>{
    const epoch=privacyBoundary?.epoch??null;
    if(epoch===null||preparedEpoch!==epoch||acknowledgedEpoch.current===epoch||exitOpen||demoOptionsOpen||notice)return;
    if(privacyBoundary?.onPrepared(epoch))acknowledgedEpoch.current=epoch;
  },[privacyBoundary?.epoch,privacyBoundary?.onPrepared,preparedEpoch,exitOpen,demoOptionsOpen,notice]);
  useEffect(() => {
    if (!demoOptionsOpen && optionsWereOpen.current) {
      const trigger = demoOptionsTrigger.current;
      const sameContext = optionsContext.current === currentOptionsContext;
      const frame = requestAnimationFrame(() => {
        if (!sameContext || !trigger || trigger !== demoOptionsTrigger.current) return;
        if (Platform.OS === 'web') trigger.focus();
        else AccessibilityInfo.sendAccessibilityEvent(trigger, 'focus');
      });
      optionsWereOpen.current = false;
      return () => cancelAnimationFrame(frame);
    }
    optionsWereOpen.current = demoOptionsOpen;
  }, [demoOptionsOpen, currentOptionsContext]);
  const stats = conversation ? attendants(conversation) : null;
  const scrollScope = screen === 'chat' && conversation ? demoSession.captureConversationContext(conversation.id) : null;
  const scrollFollow = useMemo(() => createChatScrollFollow(scrollScope?.current ?? (() => false)), [scrollScope?.token]);
  const activeScrollFollow = useRef(scrollFollow); activeScrollFollow.current = scrollFollow;
  const scrollFrame = useRef<{ owner: ReturnType<typeof createChatScrollFollow>; id: number } | null>(null);
  function scheduleScrollFollow() {
    if (activeScrollFollow.current !== scrollFollow || !scrollFollow.pending()) return;
    if (scrollFrame.current) cancelAnimationFrame(scrollFrame.current.id);
    const id = requestAnimationFrame(() => {
      if (scrollFrame.current?.id !== id || scrollFrame.current.owner !== scrollFollow) return;
      scrollFrame.current = null;
      if (activeScrollFollow.current !== scrollFollow || !messageList.current) return;
      if (scrollFollow.take()) messageList.current.scrollToEnd({ animated: false });
    });
    scrollFrame.current = { owner: scrollFollow, id };
  }
  // Stable for this immutable conversation capability. Forward the public
  // VirtualizedList measurement first, then acknowledge that specific message.
  // Media/header measurements alone must not release a pending own-send.
  const MessageCell = useMemo(() => function MessageCell({ children, item, onLayout, onFocusCapture, style }: CellRendererProps<Message>) {
    // CellRendererProps declares this capture callback; View's public typing
    // omits it. Forward the existing framework prop unchanged through a spread.
    return <View {...{ onFocusCapture }} collapsable={false} style={style} onLayout={event => {
      onLayout?.(event);
      scrollFollow.messageLayout(item.id);
      scheduleScrollFollow();
    }}>{children}</View>;
  }, [scrollFollow]);
  useLayoutEffect(() => {
    // Register true arrivals before their native layout measurement. A status
    // update or a footer play/pause resize is not a reason to scroll.
    scrollFollow.messages(conversation?.messages.map(message => message.id) ?? []);
    scheduleScrollFollow();
  }, [scrollFollow, conversation?.messages]);
  useEffect(() => () => {
    if (scrollFrame.current?.owner === scrollFollow) {
      cancelAnimationFrame(scrollFrame.current.id); scrollFrame.current = null;
    }
  }, [scrollFollow]);
  const preview = notificationPreview(state.preferences, { company: company.name, attendant: company.id === 'horizonte' ? 'Ana · equipe demo' : company.id === 'vida' ? 'Lia · equipe demo' : 'Equipe demo', message: 'Olá! Recebemos sua mensagem de exemplo.', important: true });

  const back = () => {
    if (notice) { setNotice(null); return; }
    if (demoOptionsOpen) { setDemoOptionsOpen(false); return; }
    if (audioOpen) { setAudioOpen(false); return; }
    if (attachmentOpen) { setAttachmentOpen(false); return; }
    const target = backTarget(screen, !!isStaff, linking, profileOrigin);
    if (target === 'confirm-exit') setExitOpen(true);
    else if (target === 'close-search') { setLinking(false); setQuery(''); }
    else setScreen(target);
  };
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { if (screen === 'welcome') return false; back(); return true; }); return () => listener.remove(); }, [screen, attachmentOpen, audioOpen, demoOptionsOpen, notice, linking, isStaff, profileOrigin]);
  function enter(nextActor: Actor) { dispatch({ type: 'enter', actor: nextActor }, () => { setFailNext(false); setScreen(nextActor.role === 'staff' ? nextActor.approved ? 'team' : 'pending' : 'companies'); setLinking(false); setQuery(''); setChatId(''); setAttachmentOpen(false); setAudioOpen(false); setAudioStage('ready'); }); }
  function openChat(id?: string) { const target = id ?? conversations[0]?.id; if (target) dispatch({ type: 'open-conversation', conversationId: target }, () => { setChatId(target); setScreen('chat'); setFailNext(false); }); }
  function openProfile() { if (screen !== 'profile' && screen !== 'settings') setProfileOrigin(screen === 'companies' ? 'companies' : isStaff ? 'team' : 'company'); setScreen('profile'); }
  function logout() { setExitOpen(false); setFailNext(false); dispatch({ type: 'logout' }); setScreen('welcome'); setQuery(''); setName('Marina'); setLinking(false); setChatId(''); setAttachmentOpen(false); setAudioOpen(false); setAudioStage('ready'); setProfileOrigin('companies'); }
  function send(attachment = false) {
    if (!conversation) return false;
    const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const started = attachment ? dispatch({ type: 'send', conversationId: conversation.id, time, attachment })
      : delivery?.sendDraft(time, failNext ? 'failure' : 'success') ?? false;
    if (started) {
      if (!attachment) setFailNext(false);
      const sentId = conversationById(demoSession.getSnapshot(), conversation.id)?.messages.at(-1)?.id;
      if (sentId) { scrollFollow.ownSend(sentId); scheduleScrollFollow(); }
    }
    return started;
  }
  const companyResults = companies.filter(c => isStaffSearch || linking ? matchesCompany(c.name, query) : state.linkedCompanies.includes(c.id));
  const showTabs = !!actor && (!isStaff || actor.approved) && !['welcome', 'register', 'chat', 'companies', 'staff-search', 'pending'].includes(screen);

  const headerTitle = screen === 'staff-search' ? 'Buscar empresa' : screen === 'companies' ? 'Meus vínculos' : screen === 'company' ? company.name : screen === 'team' ? 'Conversas' : screen === 'profile' ? 'Seu perfil' : screen === 'settings' ? 'Notificações' : screen === 'pending' ? 'Vínculo solicitado' : screen === 'register' ? 'Vamos começar' : isStaff ? conversation?.patientName ?? 'Conversa' : company.name;

  return <SafeAreaView style={[s.safe, Platform.OS === 'web' && { width: '100%', maxWidth: 480, alignSelf: 'center' }]}>
    <StatusBar style="dark" />
    {screen === 'chat' && conversation ? <Pressable ref={demoOptionsTrigger} testID="demo-options-trigger" accessibilityRole="button" accessibilityLabel="Opções da demonstração" accessibilityHint={'Demonstração com dados fictícios. ' + (failNext ? 'A próxima mensagem terá uma falha simulada. Abre os controles de teste.' : 'Abre os controles de falha e resposta fictícia.')} onPress={() => { optionsContext.current = currentOptionsContext; Keyboard.dismiss(); setDemoOptionsOpen(true); }} style={[s.demoStrip, s.demoOptionsTrigger, failNext && { backgroundColor: '#FFF3DD' }]}><View accessible={false} style={s.dot} /><Text style={[s.demoText, s.demoOptionsLabel]}>{compactChat ? 'DEMONSTRAÇÃO' : 'DEMONSTRAÇÃO · DADOS FICTÍCIOS'}</Text><Text accessible={false} style={s.demoOptionsSymbol}>{failNext ? '!' : '⋯'}</Text></Pressable> : <View style={s.demoStrip}><View style={s.dot} /><Text style={s.demoText}>DEMONSTRAÇÃO · DADOS FICTÍCIOS</Text></View>}
    {screen !== 'welcome' ? <View style={[s.header, compactChat && s.headerCompact]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={back} style={s.iconButton}><Text style={s.back}>‹</Text></Pressable>
      <View style={{ flex: 1 }}><Text style={s.headerTitle} numberOfLines={2}>{headerTitle}</Text>{compactChat && !isStaff ? null : <Text style={s.caption}>{screen === 'chat' ? isStaff ? company.name : 'Conversa local' : screen === 'team' ? company.name : 'ResiCheck Connect'}</Text>}</View>
      {!compactChat ? <View style={s.brandMark}><Image source={brandIcon} accessibilityLabel="Logo ResiCheck" style={{ width: 34, height: 34 }} resizeMode="contain" /></View> : null}
    </View> : null}

    {screen === 'welcome' ? <ScrollView contentContainerStyle={s.welcome}>
      <View style={s.welcomeBrand}><Image source={brandIcon} accessibilityLabel="Logo ResiCheck" style={{ width: 58, height: 58 }} resizeMode="contain" /><Text style={s.brand}>ResiCheck<Text style={{ fontWeight: '400' }}>{'\n'}Connect</Text></Text></View>
      <View style={s.welcomeArt}><View style={s.artCircle} /><View style={s.artBubble}><View style={s.artLine} /><View style={[s.artLine, { width: 75 }]} /><View style={s.artDotRow}><View style={s.artDot} /><View style={s.artDot} /><View style={s.artDot} /></View></View><View style={s.artBadge}><Text style={s.artBadgeText}>Uma conversa. Mais cuidado.</Text></View></View>
      <Text style={s.hero}>Perto de você,{ '\n' }em cada conversa.</Text>
      <Text style={s.lead}>Um canal simples para falar com a sua empresa de saúde.</Text>
      <View style={{ gap: 12, marginTop: 28 }}><Button label="Conhecer como paciente" onPress={() => enter(patient)} /><Button label="Experimentar cadastro" secondary onPress={() => setScreen('register')} /><Pressable accessibilityRole="button" onPress={() => enter(ana)} style={s.textButton}><Text style={s.link}>Explorar visão da equipe →</Text></Pressable></View>
      <Text style={s.disclaimer}>Protótipo local. Nenhuma mensagem é enviada a uma empresa real. Use somente informações fictícias.</Text>
    </ScrollView> : null}

    {screen === 'register' ? <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
      <Text style={s.eyebrow}>UM PRIMEIRO PASSO</Text><Text style={s.title}>Como podemos{ '\n' }chamar você?</Text><Text style={s.description}>Experimente o cadastro com um nome fictício. Esta demonstração não cria uma conta real.</Text>
      <Text style={s.label}>Nome de demonstração</Text><TextInput accessibilityLabel="Nome de demonstração" value={name} onChangeText={setName} maxLength={40} style={s.input} autoComplete="off" placeholder="Ex.: Marina" />
      <Info>CPF e confirmação de identidade não são solicitados nesta demonstração.</Info>
      <Button label="Continuar como paciente" disabled={!name.trim()} onPress={() => enter({ ...patient, name: name.trim() })} />
      <View style={s.divider} /><SectionTitle>Também trabalha em uma empresa?</SectionTitle><Text style={s.description}>Com convite válido do gestor, você entra diretamente. Sem convite, busque a empresa e aguarde o aceite do pedido.</Text><Button secondary label="Simular entrada com convite do gestor" onPress={() => { dispatch({ type: 'staff-invite-demo', name }, () => setScreen('team')); }} /><Text style={s.smallNote}>Convite fictício válido para Clínica Horizonte.</Text><Button secondary label="Buscar empresa sem convite" onPress={() => { dispatch({ type: 'enter', actor: { id: 'staff-pending', name: name.trim() || 'Alex', role: 'staff', approved: false } }, () => { setQuery(''); setScreen('staff-search'); }); }} />
    </ScrollView> : null}

    {screen === 'pending' ? <View style={[s.body, { flex: 1, justifyContent: 'center' }]}><Avatar label="CH" /><Text style={[s.title, { marginTop: 24 }]}>Seu pedido está{ '\n' }aguardando aceite.</Text><Text style={s.description}>Na demonstração, você solicitou vínculo de funcionário sem convite com {company.name}. Conversas só ficam disponíveis depois da aprovação.</Text><Info>Pedido fictício · nenhum cadastro foi enviado.</Info><Button secondary label="Voltar ao início" onPress={logout} /></View> : null}

    {(screen === 'companies' || isStaffSearch) ? <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
      <Text style={s.eyebrow}>{isStaffSearch || linking ? 'ENCONTRE UMA EMPRESA' : `OLÁ, ${actor?.name.toLocaleUpperCase('pt-BR')}`}</Text><Text style={s.title}>{isStaffSearch ? 'Onde você trabalha?' : linking ? 'Um novo vínculo.' : 'Com quem vamos\nconversar?'}</Text><Text style={s.description}>{isStaffSearch ? 'Sem convite do gestor, o pedido aguarda aprovação. Escolha uma empresa fictícia.' : linking ? 'Empresas fictícias para explorar o vínculo imediato.' : 'Escolha uma das suas empresas vinculadas.'}</Text>
      {isStaffSearch || linking ? <TextInput accessibilityLabel="Buscar empresa fictícia" value={query} onChangeText={setQuery} placeholder="Buscar empresa" style={s.search} /> : null}
      {companyResults.map(c => <Pressable accessibilityRole="button" accessibilityLabel={`${isStaffSearch ? 'Solicitar vínculo' : state.linkedCompanies.includes(c.id) ? 'Abrir' : 'Vincular'} ${c.name}`} key={c.id} onPress={() => { if (isStaffSearch) { dispatch({ type: 'staff-request-demo', name: actor?.name ?? name, companyId: c.id }, () => setScreen('pending')); return; } dispatch({ type: linking ? 'link' : 'company', id: c.id }, () => { setLinking(false); setQuery(''); setChatId(''); setAttachmentOpen(false); setAudioOpen(false); setAudioStage('ready'); setScreen('company'); }); }} style={({ pressed }) => [s.companyCard, pressed && s.pressed]}><Avatar label={c.initials} /><View style={{ flex: 1 }}><Text style={s.cardTitle}>{c.name}</Text><Text style={s.caption}>{isStaffSearch ? 'Solicitar como funcionário' : state.linkedCompanies.includes(c.id) ? 'Vínculo ativo' : 'Vincular como paciente'}</Text></View><Text style={s.chevron}>›</Text></Pressable>)}
      {companyResults.length === 0 ? <View accessibilityLiveRegion="polite"><SectionTitle>Nenhuma empresa encontrada</SectionTitle><Text style={s.description}>Tente outra parte do nome da empresa fictícia.</Text><Button secondary label="Limpar busca" onPress={() => setQuery('')} /></View> : null}
      {isStaffSearch ? <Button secondary label="Voltar ao cadastro" onPress={() => setScreen('register')} /> : linking ? <Button secondary label="Voltar aos meus vínculos" onPress={() => { setLinking(false); setQuery(''); }} /> : <Button secondary label="＋ Vincular outra empresa" onPress={() => { setLinking(true); setQuery(''); }} />}
      <Info>{isStaffSearch ? 'Pedido sem convite: as conversas ficam disponíveis após o aceite do gestor.' : 'O vínculo é imediato. Você acessa as informações públicas e seu próprio chat.'}</Info>{!isStaffSearch ? <Pressable accessibilityRole="button" onPress={openProfile} style={s.textButton}><Text style={s.link}>Meu perfil e preferências</Text></Pressable> : null}
    </ScrollView> : null}

    {screen === 'company' ? <ScrollView contentContainerStyle={s.body}>
      <View style={s.companyHero}><Avatar label={company.initials} /><Text style={s.companyHeroTitle}>{company.name}</Text><Text style={s.caption}>Seu canal de atendimento</Text><View style={[s.activePill, { alignSelf: 'center' }]}><Text style={s.activeText}>Vínculo ativo</Text></View></View>
      <SectionTitle>Vamos conversar?</SectionTitle><Pressable accessibilityRole="button" accessibilityLabel="Abrir meu chat" onPress={() => openChat()} style={s.chatCallout}><View style={s.chatCalloutIcon}><Text style={{ color: colors.green, fontSize: 28 }}>○</Text></View><View style={{ flex: 1 }}><Text style={s.cardTitle}>Meu chat</Text><Text style={s.caption}>Envie sua mensagem à equipe</Text></View><Text style={s.chevron}>›</Text></Pressable>
      <SectionTitle>Sobre a empresa</SectionTitle><View style={s.whiteCard}><Text style={s.label}>ENDEREÇO DE EXEMPLO</Text><Text style={s.bodyText}>{company.address}</Text><View style={s.divider} /><Text style={s.label}>TELEFONE FICTÍCIO</Text><Text style={s.bodyText}>{company.phone}</Text></View><Text style={s.smallNote}>Informações e empresas fictícias. Atendimento administrativo, sem telemedicina.</Text>
    </ScrollView> : null}

    {screen === 'team' ? <View style={s.flex}>
      <View style={[s.body, { paddingBottom: 12 }]}><View style={s.activePill}><Text style={s.activeText}>Equipe aprovada · {actor?.name}</Text></View><TextInput accessibilityLabel="Buscar paciente fictício" placeholder="Buscar conversa" value={query} onChangeText={setQuery} style={[s.search, { marginBottom: 0 }]} /></View>
      <FlatList data={conversations.filter(c => c.patientName.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')))} keyExtractor={c => c.id} contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 16 }} ListEmptyComponent={<Text style={s.description}>Nenhuma conversa encontrada.</Text>} renderItem={({ item }) => {
        const a = attendants(item);
        const principalId = `team-principal-${item.id}`;
        const lastStaffId = `team-last-sender-${item.id}`;
        return <Pressable accessibilityRole="button" accessibilityLabel={`Conversa com ${item.patientName}`}
          accessibilityHint={`Principal: ${a.principal}. Último atendente: ${a.last}.`}
          {...(Platform.OS === 'web' ? { 'aria-describedby': `${principalId} ${lastStaffId}` } : {})} onPress={() => openChat(item.id)} style={({ pressed }) => [s.conversationCard, pressed && s.pressed]}><View style={s.row}><Avatar label={item.patientName.slice(0, 1)} small /><Text style={[s.cardTitle, { flex: 1 }]}>{item.patientName}</Text><Text style={s.caption}>{item.messages.at(-1)?.time}</Text></View><Text style={[s.bodyText, { marginTop: 12 }]} numberOfLines={1}>{item.messages.at(-1)?.text ?? 'Conversa sem mensagens'}</Text><View style={s.cardDivider} /><Text nativeID={principalId} style={s.statText}>Principal: {a.principal}</Text><Text nativeID={lastStaffId} style={s.statText}>Último atendente: {a.last}</Text></Pressable>; }} ListFooterComponent={<Info>Toda a equipe aprovada vê as conversas desta empresa. Contagem de exemplo; empate não define responsável.</Info>} />
    </View> : null}

    {screen === 'chat' ? <KeyboardAvoidingView testID="chat-keyboard-frame" style={s.flex} behavior={Platform.OS === 'web' ? 'height' : 'padding'}>
      {conversation ? <>
        <FlatList CellRendererComponent={MessageCell} key={conversation.id} testID="chat-message-list" style={s.flex} ref={messageList} data={conversation.messages} keyExtractor={m => m.id} contentContainerStyle={s.messageContent} keyboardShouldPersistTaps="handled" scrollEventThrottle={32} onScroll={event => { const native = event.nativeEvent; scrollFollow.scroll(native.contentOffset.y, native.layoutMeasurement.height, native.contentSize.height); scheduleScrollFollow(); }} onScrollBeginDrag={() => scrollFollow.drag(true)} onScrollEndDrag={() => scrollFollow.drag(false)} onMomentumScrollBegin={() => scrollFollow.momentum(true)} onMomentumScrollEnd={() => scrollFollow.momentum(false)} onLayout={event => { scrollFollow.layout(event.nativeEvent.layout.height); scheduleScrollFollow(); }} onContentSizeChange={(_width, height) => { scrollFollow.content(height); scheduleScrollFollow(); }} maintainVisibleContentPosition={{ minIndexForVisible: 0 }} ListHeaderComponent={<>{isStaff && stats ? <View style={s.chatSummary}><Text style={s.statText}>Principal: {stats.principal}</Text><Text style={s.statText}>Último atendente: {stats.last}</Text></View> : null}{/* These temporary copies are a review area, not delivered messages. Keep them before the history so following the end reaches the newest text. Native anchoring protects visible message rows when this header changes height. */}<View testID="chat-local-media-review">{audioExtension?.messages(conversation.id)}{imageExtension?.messages(conversation.id)}</View><Text style={s.dayPill}>HOJE · CONVERSA DE EXEMPLO</Text></>} ListFooterComponent={<>{draftError || state.deliveryNotice ? <View testID="chat-feedback"><Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.textError}>{draftError ?? state.deliveryNotice}</Text></View> : null}</>} ListEmptyComponent={<Info>Seu chat está pronto. Envie uma mensagem fictícia para experimentar.</Info>} renderItem={({ item }) => {
          const mine = item.authorId === actor?.id;
          return <View testID={`message-${item.id}`} style={[s.message, (item.audio || item.attachment) && s.messageMedia, mine ? s.messageMine : s.messageOther]}>
            <View testID={`message-header-${item.id}`} style={[s.row, s.messageHeader]}>
              <Text style={s.messageAuthor}>{item.authorName}{item.authorRole === 'staff' ? ' · equipe demo' : ' · demo'}</Text>
              {item.important ? <Text style={s.importantLabel}>★</Text> : null}
            </View>
            {item.audio ? <Pressable accessibilityRole="button" testID={`audio-demo-${item.id}`} accessibilityLabel="Prévia visual do áudio fictício" accessibilityHint="Duração fictícia de 8 segundos. Não contém som." onPress={() => setNotice({title:'Áudio ilustrativo',body:'Os controles de áudio são uma simulação visual. Nenhum som foi gravado, enviado ou reproduzido.'})} style={s.attachmentCard}>
              <Text accessible={false} style={s.attachmentIcon}>▷</Text>
              <View testID={`audio-content-${item.id}`} style={s.mediaContent}>
                <Text testID={`audio-title-${item.id}`} style={s.messageText}>Áudio de exemplo</Text>
                <Text testID={`audio-detail-${item.id}`} style={s.caption}>00:08 · simulado · sem gravação real</Text>
              </View>
            </Pressable> : item.attachment ? <Pressable accessibilityRole="button" accessibilityLabel="Abrir anexo ilustrativo" onPress={() => setNotice({title:'Anexo ilustrativo',body:'Este cartão representa um documento fictício. Nenhum arquivo foi enviado ou salvo.'})} style={s.attachmentCard}>
              <Text accessible={false} style={s.attachmentIcon}>▤</Text>
              <View style={s.mediaContent}><Text style={s.messageText}>Guia de exemplo</Text><Text style={s.caption}>Documento fictício · sem arquivo real</Text></View>
            </Pressable> : <Text selectable accessibilityLabel={item.text} style={s.messageText}>{item.text}</Text>}
            <View testID={`message-footer-${item.id}`} style={s.messageFooter}>
              <Text testID={`message-time-${item.id}`} style={s.messageTime}>{item.time} · local</Text>
              {isStaff && (!item.delivery || item.delivery.status === 'accepted') ? <Pressable accessibilityRole="button" accessibilityLabel={`${item.important ? 'Desmarcar' : 'Marcar'} mensagem importante`} onPress={() => dispatch({ type: 'important', conversationId: conversation.id, messageId: item.id })} style={s.importantButton}><Text style={s.importantAction}>{item.important ? '★ Importante' : '☆ Marcar importante'}</Text></Pressable> : null}
            </View>
            {item.delivery ? <View testID={`delivery-${item.id}`} style={s.deliveryStatus}>
              <Text testID={`delivery-state-${item.id}`} accessibilityLiveRegion="polite" style={s.caption}>{item.delivery.status === 'pending' ? 'Pendente · simulação' : item.delivery.status === 'sending' ? 'Confirmando na simulação…' : item.delivery.status === 'accepted' ? 'Confirmado na simulação · sem envio real' : 'Não confirmado · simulação'}</Text>
              {item.delivery.status === 'failed' ? <Text accessibilityRole="alert" style={s.deliveryError}>{item.delivery.error}</Text> : null}
              {item.delivery.status === 'failed' && item.delivery.retryable && mine ? <Pressable accessibilityRole="button" testID={`delivery-retry-${item.id}`} accessibilityLabel="Tentar novamente na simulação" onPress={() => delivery?.retry(item.id)} style={s.deliveryRetry}><Text style={s.link}>Tentar novamente</Text></Pressable> : null}
            </View> : null}
          </View>;
        }} />
        <Text accessibilityLabel={draftAnalysis.graphemes === null ? 'Contagem indisponível. Revise a mensagem.' : `${draftAnalysis.graphemes} de ${messageLimits.graphemes} caracteres`} style={s.textCount}>{draftAnalysis.graphemes ?? '—'}/{messageLimits.graphemes}</Text>
        <View testID="chat-composer" style={s.composer}><Pressable accessibilityRole="button" accessibilityLabel={audioExtension ? "Gravar áudio local" : "Experimentar áudio fictício"} onPress={() => { setAttachmentOpen(false); setAudioStage('ready'); setAudioOpen(true); }} style={s.attachButton}><MicIcon /></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Adicionar anexo fictício" onPress={() => { setAudioOpen(false); setAttachmentOpen(true); }} style={s.attachButton}><Text style={s.attachSymbol}>＋</Text></Pressable><TextInput testID="chat-input" onFocus={() => { if (Platform.OS === 'web') setKeyboardVisible(true); }} onBlur={() => { if (Platform.OS === 'web') setKeyboardVisible(false); }} accessibilityLabel="Mensagem fictícia" accessibilityHint="Aceita emojis pelo teclado do sistema. Limite de 2.000 caracteres." placeholder="Digite…" placeholderTextColor={colors.muted} value={draftText} onChangeText={text => dispatch({ type: 'draft', conversationId: conversation.id, text })} multiline style={[s.messageInput, compactInputHeight !== undefined && { maxHeight: compactInputHeight }]} /><Pressable accessibilityRole="button" accessibilityLabel="Enviar mensagem local" accessibilityState={{ disabled: !draftAnalysis.valid }} disabled={!draftAnalysis.valid} onPress={() => send()} style={[s.sendButton, !draftAnalysis.valid && s.disabled]}><Text style={s.sendSymbol}>↑</Text></Pressable></View>
      </> : <View style={s.body}><Info>Esta conversa não está disponível neste perfil.</Info><Button secondary label="Voltar" onPress={back} /></View>}
    </KeyboardAvoidingView> : null}

    {screen === 'profile' ? <ScrollView contentContainerStyle={s.body}><View style={s.profileHero}><Avatar label={actor?.name.slice(0, 1) ?? 'M'} /><Text style={s.companyHeroTitle}>{actor?.name}</Text><Text style={s.caption}>{isStaff ? 'Funcionário aprovado · demonstração' : 'Paciente · demonstração'}</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Configurar notificações" onPress={() => setScreen('settings')} style={s.menuRow}><View style={{ flex: 1 }}><Text style={s.cardTitle}>Notificações</Text><Text style={s.caption}>Importância e privacidade</Text></View><Text style={s.chevron}>›</Text></Pressable>{!isStaff ? <Pressable accessibilityRole="button" onPress={() => setScreen('companies')} style={s.menuRow}><View style={{ flex: 1 }}><Text style={s.cardTitle}>Meus vínculos</Text><Text style={s.caption}>{state.linkedCompanies.length} empresas fictícias</Text></View><Text style={s.chevron}>›</Text></Pressable> : <Button secondary label={`Experimentar como ${actor?.id === ana.id ? bruno.name : ana.name}`} onPress={() => enter(actor?.id === ana.id ? bruno : ana)} />}<Info>As escolhas e mensagens ficam apenas na memória desta demonstração. Sair reinicia os dados. Não há login, notificações do sistema ou envio real.</Info><Button secondary label="Sair da demonstração" onPress={() => setExitOpen(true)} /></ScrollView> : null}

    {screen === 'settings' ? <ScrollView contentContainerStyle={s.body}>
      <Text style={s.title}>Você escolhe{ '\n' }o que aparece.</Text><Text style={s.description}>Experimente as opções em uma prévia local. Nenhuma notificação será enviada ao aparelho.</Text>
      <SectionTitle>Quais notificações receber?</SectionTitle><View style={s.segment}>{(['all', 'important'] as const).map(filter => <Pressable key={filter} accessibilityRole="radio" aria-checked={state.preferences.filter === filter} accessibilityState={{ checked: state.preferences.filter === filter }} onPress={() => dispatch({ type: 'preferences', preferences: { ...state.preferences, filter } })} style={[s.segmentItem, state.preferences.filter === filter && s.segmentSelected]}><Text style={[s.segmentText, state.preferences.filter === filter && { color: colors.white }]}>{filter === 'all' ? 'Todas' : 'Só importantes'}</Text></Pressable>)}</View>
      <SectionTitle>Privacidade da prévia</SectionTitle><Text style={s.description}>Quanto maior o nível, mais informações ficam visíveis.</Text>
      <View accessibilityRole="adjustable" aria-valuemin={1} aria-valuemax={4} aria-valuenow={state.preferences.privacy} aria-valuetext={privacyNames[state.preferences.privacy - 1]} accessibilityLabel="Nível de privacidade da prévia" accessibilityValue={{ min: 1, max: 4, now: state.preferences.privacy, text: privacyNames[state.preferences.privacy - 1] }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={({ nativeEvent }) => { const delta = nativeEvent.actionName === 'increment' ? 1 : -1; dispatch({ type: 'preferences', preferences: { ...state.preferences, privacy: Math.max(1, Math.min(4, state.preferences.privacy + delta)) as Preferences['privacy'] } }); }} style={s.privacyTrack}>{([1, 2, 3, 4] as const).map(level => <Pressable key={level} accessibilityRole="radio" aria-checked={state.preferences.privacy === level} accessibilityLabel={`Nível ${level}: ${privacyNames[level - 1]}`} accessibilityState={{ checked: state.preferences.privacy === level }} onPress={() => dispatch({ type: 'preferences', preferences: { ...state.preferences, privacy: level } })} style={s.privacyStop}><View style={[s.privacyCircle, state.preferences.privacy >= level && s.privacyCircleSelected]}><Text style={[s.privacyNumber, state.preferences.privacy >= level && { color: colors.white }]}>{level}</Text></View></Pressable>)}</View>
      <Text style={s.privacyName}>{privacyNames[state.preferences.privacy - 1]}</Text><Text style={s.previewLabel}>PRÉVIA FICTÍCIA · MENSAGEM IMPORTANTE</Text><View testID="notification-preview" style={s.notificationCard}><View style={s.row}><View style={s.notificationIcon}><Text style={{ color: 'white', fontWeight: '800' }}>R</Text></View><Text style={s.notificationApp}>{preview?.app}</Text><Text style={s.caption}>agora</Text></View>{preview?.company ? <Text style={s.notificationCompany}>{preview.company}</Text> : null}{preview?.attendant ? <Text style={s.bodyText}>{preview.attendant}</Text> : null}{preview?.message ? <Text style={s.bodyText}>{preview.message}</Text> : null}</View>
      <Info>{state.preferences.privacy === 4 ? 'Exibir a mensagem pode revelar informações pessoais na tela bloqueada. Esta prévia usa apenas dados fictícios.' : state.preferences.privacy > 1 ? 'Nome da empresa e do atendente também podem revelar seu contexto de atendimento.' : 'Mais reservado: mostra apenas o nome do aplicativo.'}</Info><View style={s.permissionRow}><Text style={[s.bodyText, { flex: 1 }]}>Permissão do sistema</Text><Text style={s.caption}>Não solicitada</Text></View><Text style={s.smallNote}>As opções não ativam push nem alteram permissões do Android ou iPhone.</Text>
    </ScrollView> : null}

    {showTabs ? <View style={s.tabs}>{(isStaff ? [{ label: 'Conversas', glyph: '○', page: 'team' as Screen }, { label: 'Perfil', glyph: '◉', page: 'profile' as Screen }] : [{ label: 'Empresa', glyph: '▥', page: 'company' as Screen }, { label: 'Chat', glyph: '○', page: 'chat' as Screen }, { label: 'Perfil', glyph: '◉', page: 'profile' as Screen }]).map(tab => <Pressable key={tab.label} accessibilityRole="tab" aria-selected={screen === tab.page || tab.page === 'profile' && screen === 'settings'} accessibilityLabel={tab.label} accessibilityState={{ selected: screen === tab.page || tab.page === 'profile' && screen === 'settings' }} onPress={() => tab.page === 'chat' ? openChat() : tab.page === 'profile' ? openProfile() : setScreen(tab.page)} style={s.tab}><View style={[s.tabIcon, (screen === tab.page || tab.page === 'profile' && screen === 'settings') && s.tabActive]}><Text style={s.tabGlyph}>{tab.glyph}</Text></View><Text style={s.tabLabel}>{tab.label}</Text></Pressable>)}</View> : null}

    <DemoModal visible={notice!==null} title={notice?.title??'Aviso'} closeLabel="Fechar aviso" onClose={()=>setNotice(null)}>
      <Text style={s.bodyText}>{notice?.body}</Text><Button label="Entendi" onPress={()=>setNotice(null)}/>
    </DemoModal>
    <DemoModal visible={exitOpen} title="Sair da demonstração?" closeLabel="Fechar confirmação de saída" onClose={() => setExitOpen(false)}>
      <Text style={s.description}>Suas mensagens, rascunhos e escolhas ficam só nesta sessão. Ao sair, os dados fictícios serão reiniciados.</Text>
      <Button label="Continuar na demonstração" onPress={() => setExitOpen(false)} />
      <Button secondary label="Sair e reiniciar dados" onPress={logout} />
    </DemoModal>
    <DemoModal visible={attachmentOpen} title="Anexo de demonstração" closeLabel="Fechar anexo de demonstração" onClose={() => setAttachmentOpen(false)}>
      {attachmentOpen&&imageExtension&&conversation?imageExtension.composer(conversation.id,()=>setAttachmentOpen(false)):<><Text style={s.description}>Adicione um cartão fictício à conversa. O protótipo não acessa seus arquivos e não faz upload.</Text>
      <View style={s.documentPreview}><Text style={s.eyebrow}>DOCUMENTO DE EXEMPLO</Text><Text style={s.sectionTitle}>Guia fictícia</Text><Text style={s.caption}>Sem dados de pacientes · sem validade</Text></View>
      <Button label="Adicionar guia fictícia" onPress={() => { if (send(true)) setAttachmentOpen(false); }} />
      <Button secondary label="Cancelar" onPress={() => setAttachmentOpen(false)} /></>}
    </DemoModal>
    <DemoModal visible={audioOpen} title="Mensagem de áudio" closeLabel="Fechar áudio de demonstração" onClose={() => setAudioOpen(false)}>
      {audioOpen&&audioExtension&&conversation?audioExtension.composer(conversation.id,()=>setAudioOpen(false)):<>
      <Text style={s.description}>Experimente os controles. O microfone não é acessado e nenhum som é gravado.</Text>
      <View style={s.documentPreview}><Text accessibilityLiveRegion="polite" style={s.eyebrow}>{audioStage === 'recording' ? 'GRAVAÇÃO SIMULADA' : audioStage === 'review' ? 'PRÉVIA VISUAL · SEM SOM' : 'DEMONSTRAÇÃO'}</Text><AudioWaveform /><Text style={[s.caption, { textAlign: 'center' }]}>{audioStage === 'ready' ? '00:00' : '00:08 · duração fictícia'}</Text></View>
      <Button secondary={audioStage === 'review'} label={audioStage === 'ready' ? 'Simular gravação' : audioStage === 'recording' ? 'Parar e revisar' : 'Ouvir prévia ilustrativa'} onPress={() => {
        if (audioStage === 'ready') setAudioStage('recording');
        else if (audioStage === 'recording') setAudioStage('review');
        else setNotice({title:'Prévia visual',body:'Este exemplo não contém som. A gravação e a reprodução reais serão desenvolvidas com permissão de microfone e arquivos privados.'});
      }} />
      {audioStage === 'review' ? <Button label="Enviar áudio fictício" onPress={() => { if (conversation) dispatch({ type: 'send', conversationId: conversation.id, time: 'Agora', audio: true }, () => setAudioOpen(false)); }} /> : null}
      <Button secondary label="Cancelar áudio" onPress={() => setAudioOpen(false)} />
      </>}
    </DemoModal>
    <MediaWindow visible={demoOptionsOpen} onClose={() => setDemoOptionsOpen(false)} onShow={() => { if (Platform.OS !== 'web' && demoOptionsTitle.current) AccessibilityInfo.sendAccessibilityEvent(demoOptionsTitle.current, 'focus'); }}>
      <View style={s.modalOverlay}>
        <View testID="demo-options-panel" accessibilityViewIsModal style={[s.modalCard, s.demoOptionsCard]}>
          <View style={s.demoOptionsHeader}>
            <NativeText ref={demoOptionsTitle} accessibilityRole="header" style={[s.sectionTitle, { flex: 1, minWidth: 0 }]}>Opções da demonstração</NativeText>
            <Pressable testID="demo-options-close" accessibilityRole="button" accessibilityLabel="Fechar opções da demonstração" onPress={() => setDemoOptionsOpen(false)} style={s.iconButton}><Text style={s.link}>Fechar</Text></Pressable>
          </View>
          <ScrollView style={s.demoOptionsScroll} contentContainerStyle={s.demoOptionsContent} keyboardShouldPersistTaps="handled">
            <Text style={s.bodyText}>Mensagens e escolhas ficam apenas nesta sessão. Não há envio real.</Text>
            <Button secondary label="Sobre esta demonstração" onPress={()=>{setDemoOptionsOpen(false);setNotice({title:'Sobre esta demonstração',body:'Mensagens e mídias deste teste ficam só neste aparelho. Nenhum atendimento foi iniciado.'});}}/>
            <Pressable testID="delivery-failure-toggle" accessibilityRole="checkbox" accessibilityLabel="Simular falha no próximo envio" aria-checked={failNext} accessibilityState={{ checked: failNext }} onPress={() => setFailNext(value => !value)} style={[s.deliveryToggle, failNext && { backgroundColor: colors.pale }]}><Text style={s.bodyText}>{failNext ? '☑' : '☐'} Simular falha no próximo envio</Text></Pressable>
            {!isStaff && conversation ? <Button secondary label="Experimentar uma resposta simulada" onPress={() => dispatch({ type: 'simulate-reply', conversationId: conversation.id }, () => setDemoOptionsOpen(false))} /> : null}
            <Text style={s.caption}>{draftText.trim() ? 'Rascunho nesta conversa · só nesta sessão' : 'Demonstração · mensagens apenas neste aparelho'}</Text>
          </ScrollView>
        </View>
      </View>
    </MediaWindow>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  headerCompact: { paddingVertical: 8 },
  audioWaveform: { height: 48, width: '100%', marginVertical: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  audioWaveBar: { flex: 1, maxWidth: 18, borderRadius: 3, backgroundColor: colors.dark },
  textCount: { paddingHorizontal: 18, paddingTop: 5, textAlign: 'right', fontSize: 11, color: colors.muted, backgroundColor: colors.white },
  textError: { paddingHorizontal: 18, paddingVertical: 6, fontSize: 12, color: '#8C3027', backgroundColor: colors.white },
  draftStatus: { paddingHorizontal: 18, paddingVertical: 6, backgroundColor: colors.white },
  deliveryTools: { paddingHorizontal: 18, paddingVertical: 6, gap: 3, backgroundColor: colors.white },
  deliveryToggle: { minHeight: 48, justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.line, padding: 10 },
  deliveryStatus: { alignSelf: 'stretch', marginTop: 8, gap: 5, minWidth: 0 },
  deliveryError: { fontSize: 12, color: '#8A3429', flexShrink: 1 },
  deliveryRetry: { minHeight: 48, minWidth: 48, paddingVertical: 10, justifyContent: 'center' },
  demoOptionsTrigger: { minHeight: 48, paddingHorizontal: 12 },
  demoOptionsLabel: { flex: 1, textAlign: 'center' },
  demoOptionsSymbol: { width: 24, textAlign: 'center', fontSize: 18, color: colors.green },
  demoOptionsCard: { maxHeight: '85%', padding: 0, overflow: 'hidden' },
  demoOptionsHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 12, gap: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  demoOptionsScroll: { flexGrow: 0, flexShrink: 1 },
  demoOptionsContent: { padding: 18, gap: 14 },
  safe: { flex: 1, backgroundColor: colors.background }, flex: { flex: 1 }, demoStrip: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#EAF2E9', paddingVertical: 6 }, dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.green }, demoText: { fontSize: 9, letterSpacing: 1.2, fontWeight: '700', color: colors.green },
  header: { flexDirection: 'row', gap: 5, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.white }, headerTitle: { fontSize: 20, fontWeight: '700', color: colors.ink, letterSpacing: -0.5 }, caption: { fontSize: 12, lineHeight: 19, color: colors.muted }, iconButton: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' }, back: { fontSize: 36, color: colors.green, marginTop: -4 }, brandMark: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.pale, alignItems: 'center', justifyContent: 'center', marginRight: 8 }, brandMarkText: { fontSize: 20, fontWeight: '800', color: colors.green },
  welcome: { padding: 28, paddingTop: 32, flexGrow: 1, justifyContent: 'center' }, welcomeBrand: { flexDirection: 'row', gap: 13, alignItems: 'center' }, bigMark: { width: 54, height: 58, borderRadius: 18, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }, bigMarkText: { fontSize: 35, fontWeight: '800', color: colors.white }, brand: { fontSize: 24, lineHeight: 25, color: colors.dark, fontWeight: '800', letterSpacing: -0.7 }, hero: { fontSize: 34, lineHeight: 39, letterSpacing: -1.1, color: colors.dark, fontWeight: '700', marginBottom: 14 }, lead: { fontSize: 16, lineHeight: 25, color: colors.muted, maxWidth: 300 }, welcomeArt: { height: 192, marginVertical: 15, justifyContent: 'center', alignItems: 'center' }, artCircle: { position: 'absolute', width: 170, height: 170, borderRadius: 100, backgroundColor: '#E0ECE1' }, artBubble: { width: 162, height: 112, borderRadius: 27, borderBottomLeftRadius: 6, backgroundColor: colors.white, padding: 25, transform: [{ rotate: '-5deg' }], elevation: 2 }, artLine: { width: 110, height: 7, borderRadius: 8, backgroundColor: '#D7E5DA', marginBottom: 10 }, artDotRow: { flexDirection: 'row', gap: 7, marginTop: 6 }, artDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.green }, artBadge: { position: 'absolute', bottom: 17, right: 0, borderRadius: 12, padding: 12, backgroundColor: colors.green }, artBadgeText: { color: colors.white, fontSize: 11, fontWeight: '600' }, disclaimer: { fontSize: 11, lineHeight: 17, color: colors.muted, textAlign: 'center', marginTop: 22 },
  body: { padding: 22, paddingBottom: 28, gap: 4 }, eyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 1.5, color: colors.green, marginTop: 12, marginBottom: 8 }, title: { fontSize: 29, lineHeight: 35, letterSpacing: -0.8, fontWeight: '700', color: colors.dark, marginBottom: 10 }, description: { fontSize: 14, lineHeight: 22, color: colors.muted, marginBottom: 16 }, bodyText: { fontSize: 14, lineHeight: 22, color: colors.ink }, sectionTitle: { fontSize: 18, fontWeight: '700', color: colors.ink, marginTop: 17, marginBottom: 12, letterSpacing: -0.3 }, label: { fontSize: 11, color: colors.muted, fontWeight: '600', marginTop: 8, marginBottom: 9, letterSpacing: 0.4 }, input: { minHeight: 54, borderWidth: 1, borderColor: colors.line, borderRadius: 14, backgroundColor: colors.white, paddingHorizontal: 16, color: colors.ink, fontSize: 16, marginBottom: 10 }, search: { minHeight: 50, borderWidth: 1, borderColor: colors.line, borderRadius: 16, backgroundColor: colors.white, paddingHorizontal: 16, color: colors.ink, fontSize: 14, marginBottom: 15, marginTop: 12 },
  button: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: colors.green, marginVertical: 3 }, buttonText: { color: colors.white, fontSize: 14, fontWeight: '700', textAlign: 'center' }, secondaryButton: { backgroundColor: colors.pale }, disabled: { opacity: 0.4 }, pressed: { opacity: 0.75 }, textButton: { minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 10 }, link: { color: colors.green, fontWeight: '600', fontSize: 12 }, info: { borderRadius: 15, backgroundColor: '#EDF2E9', padding: 15, marginVertical: 14 }, infoText: { color: '#4D6353', fontSize: 12, lineHeight: 19 }, divider: { height: 1, backgroundColor: colors.line, marginVertical: 14 },
  avatar: { width: 52, height: 52, borderRadius: 18, backgroundColor: colors.pale, justifyContent: 'center', alignItems: 'center' }, avatarText: { color: colors.green, fontWeight: '700', fontSize: 19 }, avatarSmall: { width: 42, height: 42, borderRadius: 15 }, companyCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 20, padding: 18, marginBottom: 12, minHeight: 98 }, cardTitle: { fontSize: 16, fontWeight: '700', color: colors.ink, lineHeight: 23, letterSpacing: -0.3 }, chevron: { color: colors.green, fontSize: 26, paddingLeft: 2 }, companyHero: { alignItems: 'center', paddingTop: 18, paddingBottom: 16, gap: 5 }, companyHeroTitle: { fontSize: 23, color: colors.dark, fontWeight: '700', marginTop: 12, letterSpacing: -0.5 }, activePill: { alignSelf: 'flex-start', backgroundColor: colors.pale, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 15, marginVertical: 7 }, activeText: { color: colors.green, fontSize: 11, fontWeight: '600' }, chatCallout: { minHeight: 95, flexDirection: 'row', alignItems: 'center', gap: 15, backgroundColor: '#E0EFDF', borderRadius: 20, padding: 20 }, chatCalloutIcon: { width: 40, height: 40, borderRadius: 15, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }, whiteCard: { borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 18, paddingTop: 10, backgroundColor: colors.white }, smallNote: { fontSize: 11, lineHeight: 18, color: colors.muted, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11 }, conversationCard: { borderWidth: 1, borderColor: colors.line, borderRadius: 20, padding: 18, backgroundColor: colors.white, marginBottom: 12 }, cardDivider: { height: 1, backgroundColor: colors.line, marginVertical: 12 }, statText: { fontSize: 11, color: colors.muted, lineHeight: 18 }, chatSummary: { backgroundColor: colors.white, paddingHorizontal: 24, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }, messageContent: { paddingHorizontal: 18, paddingTop: 17, paddingBottom: 10, flexGrow: 1 }, dayPill: { textAlign: 'center', color: colors.muted, fontSize: 9, letterSpacing: 1, marginBottom: 22 }, message: { maxWidth: '88%', minWidth: 145, padding: 14, borderRadius: 18, marginBottom: 13 }, messageMedia: { width: '88%', maxWidth: 360, minWidth: 0, flexShrink: 0 }, messageHeader: { minWidth: 0, flexShrink: 0, alignItems: 'flex-start' }, mediaContent: { flex: 1, minWidth: 0 }, messageMine: { alignSelf: 'flex-end', backgroundColor: '#DCEEDD', borderBottomRightRadius: 4 }, messageOther: { alignSelf: 'flex-start', backgroundColor: colors.white, borderBottomLeftRadius: 4, borderWidth: 1, borderColor: '#E7EBE3' }, messageAuthor: { fontSize: 10, color: colors.green, fontWeight: '700', marginBottom: 6, flex: 1, minWidth: 0 }, messageText: { fontSize: 14, lineHeight: 22, color: colors.ink }, messageFooter: { alignItems: 'flex-end', marginTop: 7, flexShrink: 0 }, messageTime: { fontSize: 9, color: colors.muted }, importantLabel: { color: '#7A591F', fontSize: 13 }, importantButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 }, importantAction: { fontSize: 10, color: colors.green }, composer: { flexDirection: 'row', gap: 8, alignItems: 'flex-end', backgroundColor: colors.white, padding: 12, borderTopWidth: 1, borderTopColor: colors.line }, attachButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }, attachSymbol: { fontSize: 28, color: colors.green }, messageInput: { flex: 1, borderRadius: 22, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.background, minHeight: 48, maxHeight: 120, paddingHorizontal: 14, paddingVertical: 13, fontSize: 13, color: colors.ink }, sendButton: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.green, justifyContent: 'center', alignItems: 'center' }, sendSymbol: { fontSize: 28, color: colors.white }, simulateButton: { padding: 10, minHeight: 48, alignItems: 'center', backgroundColor: colors.background }, attachmentCard: { width: '100%', flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 64, flexShrink: 0 }, attachmentIcon: { color: colors.green, fontSize: 28 },
  profileHero: { alignItems: 'center', paddingVertical: 20 }, menuRow: { flexDirection: 'row', alignItems: 'center', padding: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, borderRadius: 18, marginBottom: 12 }, segment: { flexDirection: 'row', backgroundColor: '#E7EDE4', padding: 4, borderRadius: 17, marginBottom: 15 }, segmentItem: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14 }, segmentSelected: { backgroundColor: colors.green }, segmentText: { fontSize: 12, color: colors.green, fontWeight: '700' }, privacyTrack: { flexDirection: 'row', backgroundColor: colors.pale, borderRadius: 30, paddingHorizontal: 5, marginVertical: 8 }, privacyStop: { flex: 1, height: 56, justifyContent: 'center', alignItems: 'center' }, privacyCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#C6D7C9' }, privacyCircleSelected: { backgroundColor: colors.green, borderColor: colors.green }, privacyNumber: { fontSize: 13, fontWeight: '700', color: colors.green }, privacyName: { fontSize: 14, color: colors.green, fontWeight: '700', textAlign: 'center', marginTop: 7, marginBottom: 24 }, previewLabel: { fontSize: 9, letterSpacing: 1, color: colors.muted, marginBottom: 9 }, notificationCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 20, padding: 17, gap: 6, minHeight: 75 }, notificationIcon: { width: 24, height: 24, borderRadius: 8, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }, notificationApp: { flex: 1, fontSize: 12, fontWeight: '700', color: colors.ink }, notificationCompany: { fontSize: 14, fontWeight: '700', color: colors.ink, marginTop: 6 }, permissionRow: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 12 },
  tabs: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 5, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line }, tab: { flex: 1, minHeight: 64, alignItems: 'center', gap: 3 }, tabIcon: { width: 60, height: 33, alignItems: 'center', justifyContent: 'center', borderRadius: 18 }, tabActive: { backgroundColor: colors.pale }, tabGlyph: { fontSize: 23, color: colors.green }, tabLabel: { fontSize: 10, fontWeight: '600', color: colors.ink }, modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#142C2470', padding: 16 }, modalCard: { backgroundColor: colors.white, padding: 22, borderRadius: 25, gap: 8 }, documentPreview: { padding: 22, borderRadius: 15, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.line, marginBottom: 12 },
});
