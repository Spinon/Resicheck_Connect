import {profileAllowsMembership} from './registration-membership-gate.ts';
import {ConnectVersionFooter} from './ConnectBuildInfo.tsx';
import{createCompanyPreviewDraft,manualPreviewNotice,matchesLegalSpelling}from'./company-preview-draft.ts';
import{canonicalRegistryCnpj}from'../../../packages/access/src/company-registry.ts';
import type{CompanyPreview}from'../../../packages/chat-client/src/company-preview.ts';
import {publicAuthError} from '../../../packages/session/src/public-auth-error.ts';
import {registrationAuthNotice} from './registration-auth-notice.ts';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Keyboard,KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { IdentityBadge } from './IdentityBadge.tsx';
import { validateCompany, validateProfile,validateCredentials,validateEmail,validateNewPassword, type CompanyForm, type CompanyStatus, type ProfileForm, type ProfileStatus,type RegistrationField } from './registration-forms.ts';
import {createIdentifierEditor,editRegistrationInput,formatRegistrationIdentifier,selectRegistrationIdentifier,beginRegistrationIdentifierSelection,type RegistrationIdentifier,type IdentifierSelection,type IdentifierEditor} from './registration-identifiers.ts';

type Stage='login'|'signup'|'forgot-password'|'reset-password'|'profile'|'company'|'status'|'profile-correction'|'company-correction'|'withdraw-profile'|'withdraw-company';
type Credentials=Readonly<{email:string;password:string}>;
export type RegistrationScreenProps={
  /** Explicit connected test cut; offline copy remains the default. */
  connectedPending?:boolean;
  /** Eligible own request IDs from the session-bound registry binding; no opt-in by default. */
  companyRegistryRequestIds?:readonly string[];
  /** Safe host-owned Auth feedback survives protected presentation remounts. */
  authNotice?:string|null;
  /** Explicit same-owner recovery; no credentials are supplied by this control. */
  restoreSession?:Readonly<{available:boolean;retry:()=>void}>;
  /** Opaque local session generation, changed at logout/account switch. Never use a token. */
  scopeKey:string; stage:Stage; profile:ProfileStatus|null; company:CompanyStatus|null;
  companies?:readonly CompanyStatus[]; loading?:boolean; statusNotice?:'loading'|'unavailable'|null;
  afterCompanyWithdrawal?:boolean;companySubmissionUncertain?:boolean;companySubmissionRejected?:boolean;profileSubmissionRefused?:boolean;onRetryCompany?:(signal:AbortSignal)=>Promise<void>;
  /** Present only when the host has a password reset port. */
  resetStep?:null|'code'|'password'|'changed'; resetNotice?:string|null;
  onForgotPassword?:(email:string,signal:AbortSignal)=>Promise<void>;onHaveCode?:(email:string)=>void;
  onResetPassword?:(input:Readonly<{code:string;password:string}>,signal:AbortSignal)=>Promise<void>;
  signupOutcome?:'submitted'|'uncertain'|null; onRestartSignup?:()=>void;
  onStage:(stage:Stage)=>void; onSignIn:(input:Credentials,signal:AbortSignal)=>Promise<void>;
  onSignUp:(input:Credentials,signal:AbortSignal)=>Promise<void>;
  onProfile:(input:ProfileForm,signal:AbortSignal)=>Promise<void>;
  onCompany:(input:CompanyForm,signal:AbortSignal)=>Promise<void>;
  /** Explicit candidate only; no automatic lookup or submission. */
  submitAndCheck?:boolean;
  onContinueCompany?:(id:string)=>void;
  onCompanyPreview?:(cnpj:string,signal:AbortSignal)=>Promise<CompanyPreview>;
  onRefresh:(signal:AbortSignal)=>Promise<void>; onSignOut:()=>void;
  hasMoreCompanies?:boolean;onMoreCompanies?:(signal:AbortSignal)=>Promise<void>;
  companyRequestIds?:readonly string[];selectedCompanyRequestId?:string|null;selectedCompany?:CompanyStatus|null;
  onChooseCompanyCorrection?:(request:string)=>void;onChooseCompanyWithdrawal?:(request:string)=>void;
  onResubmitProfile?:(input:ProfileForm,signal:AbortSignal)=>Promise<void>;onResubmitCompany?:(input:CompanyForm,signal:AbortSignal)=>Promise<void>;
  onWithdrawProfile?:(signal:AbortSignal)=>Promise<void>;onWithdrawCompany?:(signal:AbortSignal)=>Promise<void>;
};
// The public receipt must not reveal whether this email already has an account.
const signupSteps='Conta nova? Confira a caixa de entrada e o spam. Se nada chegar, confira se digitou o endereço certo antes de tentar de novo.\n\nJá confirmou o e-mail? Não será enviada outra confirmação. Entre com a senha que já usava. Esqueceu a senha? Toque em Ir para entrar e depois em Esqueci minha senha.';
// Same words for every refusal: never confirm that a CPF already has an account.
const profileRefusal='Não foi possível criar a conta com estes dados. Confira o CPF. Se você já tem uma conta no Connect, toque em Sair e entre com o e-mail dela.';
const signupReceipt='Solicitação recebida. '+signupSteps;
const signupUncertain='Não foi possível confirmar o resultado. Antes de tentar de novo, confira seu e-mail ou tente entrar.\n\n'+signupSteps;

const labels={login:'Entrar',signup:'Criar conta','forgot-password':'Recuperar senha','reset-password':'Criar nova senha',profile:'Seus dados',company:'Cadastrar empresa',status:'Andamento do cadastro','profile-correction':'Corrigir meus dados','company-correction':'Corrigir dados da empresa','withdraw-profile':'Desistir deste cadastro','withdraw-company':'Desistir da solicitação da empresa'};
const states={pending:'Em análise',approved:'Aprovado',rejected:'Não aprovado'};
/** Shared registration screens; the connected assembly supplies admitted Auth ports. */
export function RegistrationScreens(props:RegistrationScreenProps){
  const form=props.stage==='company'||props.stage==='company-correction';
  const stage=form&&!profileAllowsMembership(props.profile)?'status':props.stage;
  return <Fields key={props.scopeKey+':'+stage+':'+(props.selectedCompanyRequestId??'')+':'+(props.signupOutcome??'')+':'+(props.resetStep??'')} {...props} stage={stage}/>;
}
function useIdentifierInput(kind:RegistrationIdentifier){
  const [editor,setEditor]=useState(createIdentifierEditor),current=useRef(editor);
  function publish(next:IdentifierEditor){if(next===current.current)return;current.current=next;setEditor(next);}
  const android=Platform.OS==='android';
  return {text:editor.text,selection:editor.selection,
    change(text:string){
      const edit=editRegistrationInput(kind,current.current,text,android);
      publish(edit.editor);
      return edit.formatted;
    },
    finish(){
      if(!android)return;
      const text=formatRegistrationIdentifier(kind,current.current.text);
      if(text!==current.current.text)publish({...current.current,text});
    },
    select:(range:IdentifierSelection)=>publish(selectRegistrationIdentifier(current.current,range)),
    beginSelection:()=>publish(beginRegistrationIdentifierSelection(current.current)),
    clear:()=>publish(createIdentifierEditor())};
}
function Fields(props:RegistrationScreenProps){
  const [tradeName,setTradeName]=useState('');
  const cpfInput=useIdentifierInput('cpf'),cnpjInput=useIdentifierInput('cnpj');
  const cpf=formatRegistrationIdentifier('cpf',cpfInput.text);
  const cnpj=formatRegistrationIdentifier('cnpj',cnpjInput.text);
  const [code,setCode]=useState('');
  const resetForm=props.stage==='forgot-password'||props.stage==='reset-password'&&props.resetStep!=='changed';
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[name,setName]=useState(props.stage==='profile-correction'&&props.profile?.kind==='profile'?props.profile.name:props.stage==='company-correction'?props.selectedCompany?.name??'':''),[address,setAddress]=useState(props.stage==='company-correction'?props.selectedCompany?.address??'':''),[phone,setPhone]=useState(props.stage==='company-correction'?props.selectedCompany?.phone??'':'');
  const previewDraft=useRef<ReturnType<typeof createCompanyPreviewDraft>|null>(null);
  if(!previewDraft.current)previewDraft.current=createCompanyPreviewDraft({cnpj,name,address,phone});
  const previewRequest=useRef<AbortController|null>(null),[previewBusy,setPreviewBusy]=useState(false),[previewNotice,setPreviewNotice]=useState('');
  function syncPreviewFields(){const value=previewDraft.current!.values();setName(value.name);setAddress(value.address);setPhone(value.phone);}
  function editCompany(field:'name'|'address'|'phone'|'cnpj',value:string){
    if(field==='cnpj'){previewRequest.current?.abort();previewRequest.current=null;setPreviewBusy(false);setPreviewNotice('');value=cnpjInput.change(value);}
    previewDraft.current!.edit(field,value);syncPreviewFields();
  }
  async function previewCompany(){
    if(!props.onCompanyPreview||previewRequest.current||current.current||busy)return;
    const captured=previewDraft.current!.begin();if(!captured){invalid({field:'cnpj',error:'Confira o CNPJ antes de buscar os dados.'});return;}
    syncPreviewFields();const ac=new AbortController();previewRequest.current=ac;setPreviewBusy(true);setPreviewNotice('');
    try{
      const response=await props.onCompanyPreview(captured.cnpj,ac.signal);
      if(!alive.current||ac.signal.aborted||previewRequest.current!==ac)return;
      const applied=previewDraft.current!.apply(captured,response);if(!applied.accepted)return;syncPreviewFields();
      setPreviewNotice(response.state==='not-found'?'Não encontramos este CNPJ. Confira os dados ou tente novamente.':
        (response.registrationStatus===2?'Confira os dados':'A empresa não consta como ativa')+' na base de '+response.datasetMonth.slice(5)+'/'+response.datasetMonth.slice(0,4)+'.');
    }catch{if(alive.current&&!ac.signal.aborted&&previewRequest.current===ac)setPreviewNotice(manualPreviewNotice);}
    finally{if(alive.current&&previewRequest.current===ac){previewRequest.current=null;setPreviewBusy(false);}}
  }
  const [working,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [passwordVisible,setPasswordVisible]=useState(false);
  const passwordSelection=useRef<IdentifierSelection>({start:0,end:0});
  function togglePassword(){
    if(busy)return;const node=inputs.current.password,selection={...passwordSelection.current};
    setPasswordVisible(value=>!value);
    requestAnimationFrame(()=>{if(alive.current&&inputs.current.password===node)node?.setNativeProps({selection});});
  }
  const [uncertain,setRecoveryNeeded]=useState(false);
  const refused=props.stage==='profile'&&props.profileSubmissionRefused===true,recoveryNeeded=uncertain&&!refused;
  const [problem,setProblem]=useState<{field:RegistrationField;error:string}|null>(null);
  const inputs=useRef<Partial<Record<RegistrationField,TextInput|null>>>({}),alive=useRef(true);
  const scroll=useRef<ScrollView|null>(null),focusedInput=useRef<RegistrationField|null>(null);
  const viewport=useRef<View|null>(null);
  const scrollOffset=useRef(0),[keyboardInset,setKeyboardInset]=useState(0);
  const confirmation=publicAuthError({code:'email_not_confirmed'});
  const recoverable=props.stage==='login'&&props.restoreSession?.available===true&&typeof props.restoreSession.retry==='function';
  const admittedNotice=registrationAuthNotice(props.authNotice??null);
  const authFeedback=recoverable?'Não foi possível recuperar sua entrada. Confira a conexão e tente novamente.':props.stage==='login'?(admittedNotice===confirmation?'Confirme seu e-mail antes de entrar. Abra o link de confirmação na sua caixa de entrada ou no spam e depois tente novamente.':admittedNotice):null;
  const busy=working||props.loading===true,companies=props.companies??(props.company?[props.company]:[]);
  const current=useRef<AbortController|null>(null);
  const [showContacts,setShowContacts]=useState<boolean|null>(null);
  const contacts=showContacts??false;
  const official=previewDraft.current.officialName();
  const differentName=!!official&&!matchesLegalSpelling(name,official);
  const lookup=props.onCompanyPreview&&(props.stage==='company'||props.stage==='company-correction')?canonicalRegistryCnpj(cnpj):null;
  const invalidCnpj=!canonicalRegistryCnpj(cnpj)&&cnpj.replace(/[^a-z0-9]/gi,'').length>=14;
  useEffect(()=>{
    if(!lookup||previewNotice||busy||previewBusy)return;
    const timer=setTimeout(()=>{void previewCompany();},400);
    return ()=>clearTimeout(timer);
  },[lookup,previewNotice,busy,previewBusy]);
  function reveal(field:RegistrationField){
    if(!alive.current||Platform.OS==='web')return;const node=inputs.current[field],scroller=scroll.current,frame=viewport.current;if(!node||!scroller||!frame)return;
    const valid=()=>alive.current&&scroll.current===scroller&&viewport.current===frame&&inputs.current[field]===node&&focusedInput.current===field;
    // Both input and viewport are measured in window coordinates: the QA shell
    // has a toolbar/safe area, so content-relative Y is not keyboard screen Y.
    try{frame.measureInWindow((_sx,sy,_sw,sh)=>{if(!valid())return;node.measureInWindow((_x,y,_w,h)=>{
      if(!valid()||![sy,sh,y,h].every(Number.isFinite)||sh<=0||h<=0)return;
      const metrics=Keyboard.metrics(),bottom=Math.min(sy+sh,metrics?.screenY??sy+sh)-16,top=sy+16;
      // Edge-to-edge Android may leave the viewport behind the IME. Only add
      // the actually occluded area; don't duplicate an already resized window.
      const inset=metrics?Math.max(0,sy+sh-metrics.screenY):0;setKeyboardInset(previous=>previous===inset?previous:inset);
      const delta=y+h>bottom?y+h-bottom:y<top?y-top:0;
      if(bottom>top&&Math.abs(delta)>1)scroller.scrollTo({y:Math.max(0,scrollOffset.current+delta),animated:true});
    });});}catch{}
  }
  useEffect(()=>{alive.current=true;requestAnimationFrame(()=>{if(alive.current&&!focusedInput.current){scrollOffset.current=0;scroll.current?.scrollTo({y:0,animated:false});}});const show=Keyboard.addListener('keyboardDidShow',()=>{requestAnimationFrame(()=>{if(focusedInput.current)reveal(focusedInput.current);});}),hide=Keyboard.addListener('keyboardDidHide',()=>{if(alive.current)setKeyboardInset(0);});return()=>{alive.current=false;show.remove();hide.remove();previewRequest.current?.abort();previewDraft.current?.cancel();current.current?.abort();current.current=null;};},[]);
  function invalid(error:{field:RegistrationField;error:string}){if(error.field==='address'||error.field==='phone')setShowContacts(true);setProblem(error);setNotice('');requestAnimationFrame(()=>{if(alive.current){inputs.current[error.field]?.focus();reveal(error.field);}});}
  async function submit(){
    setPasswordVisible(false);
    if(current.current||previewRequest.current||busy||recoveryNeeded||(props.stage==='signup'&&props.signupOutcome))return;
    let action:(signal:AbortSignal)=>Promise<void>;
    if(props.stage==='login'||props.stage==='signup'){
      const checked=validateCredentials({email,password});if(!checked.ok){invalid(checked);return;}const credentials=checked.value;
      action=s=>props.stage==='login'?props.onSignIn(credentials,s):props.onSignUp(credentials,s);
    }else if(props.stage==='forgot-password'){
      const checked=validateEmail(email);if(!checked.ok){invalid(checked);return;}
      action=s=>props.onForgotPassword?props.onForgotPassword(checked.value,s):Promise.reject(Error('Registration unavailable'));
    }else if(props.stage==='reset-password'){
      const checked=validateNewPassword({code,password},props.resetStep!=='password');if(!checked.ok){invalid(checked);return;}
      action=s=>props.onResetPassword?props.onResetPassword(checked.value,s):Promise.reject(Error('Registration unavailable'));
    }else if(props.stage==='profile'||props.stage==='profile-correction'){
      const result=validateProfile({name,cpf});if(!result.ok){invalid(result);return;}const handler=props.stage==='profile-correction'?props.onResubmitProfile:props.onProfile;action=s=>handler?handler(result.value,s):Promise.reject(Error('Registration unavailable'));
    }else if(props.stage==='company'||props.stage==='company-correction'){
      if(!canonicalRegistryCnpj(cnpj)){invalid({field:'cnpj',error:'Confira as 14 posições do CNPJ, incluindo os dois números finais.'});return;}
      if(lookup&&!previewNotice){await previewCompany();return;}
      if(differentName){invalid({field:'name',error:'Confira a razão social encontrada para esse CNPJ.'});return;}
      const result=validateCompany({name:official??name,tradeName,cnpj,address,phone});if(!result.ok){invalid(result);return;}const handler=props.stage==='company-correction'?props.onResubmitCompany:props.onCompany;action=s=>handler?handler(result.value,s):Promise.reject(Error('Registration unavailable'));
    }else if(props.stage==='withdraw-profile')action=s=>props.onWithdrawProfile?props.onWithdrawProfile(s):Promise.reject(Error('Registration unavailable'));
    else if(props.stage==='withdraw-company')action=s=>props.onWithdrawCompany?props.onWithdrawCompany(s):Promise.reject(Error('Registration unavailable'));
    else action=props.onRefresh;
    const controller=new AbortController();current.current=controller;setBusy(true);setNotice('');setProblem(null);
    try{
      await action(controller.signal);if(current.current!==controller||controller.signal.aborted)return;
      // The host owns this result, so it survives leaving the app to read the e-mail.
      if(resetForm)return;
      setPassword('');setPasswordVisible(false);cpfInput.clear();cnpjInput.clear();
      setNotice(props.stage==='signup'?signupReceipt:props.stage==='status'?'Andamento atualizado.':props.connectedPending?'Solicitação pendente recebida. Consulte o andamento.':'Etapa recebida no teste. Confira o andamento.');
    }catch{if(current.current===controller&&!controller.signal.aborted){setNotice(props.stage==='login'?'Não foi possível entrar. Confira e-mail, senha e confirmação do e-mail.':props.stage==='signup'?signupUncertain:'Não foi possível confirmar esta etapa. Consulte o andamento antes de tentar enviar novamente.');setRecoveryNeeded(props.stage==='profile'||props.stage==='company'||props.stage==='profile-correction'||props.stage==='company-correction'||props.stage==='withdraw-profile'||props.stage==='withdraw-company');}}
    finally{if(current.current===controller){current.current=null;setBusy(false);}}
  }
  async function checkStatus(){
    if(current.current||busy)return;const controller=new AbortController();current.current=controller;setBusy(true);setNotice('');
    try{await props.onRefresh(controller.signal);if(current.current!==controller||controller.signal.aborted)return;setRecoveryNeeded(false);setNotice('Andamento atualizado.');}
    catch{if(current.current===controller&&!controller.signal.aborted)setNotice('Não foi possível consultar seu andamento. Tente novamente.');}
    finally{if(current.current===controller){current.current=null;setBusy(false);}}
  }
  function leave(){previewRequest.current?.abort();previewRequest.current=null;previewDraft.current?.cancel();current.current?.abort();current.current=null;setPassword('');cpfInput.clear();cnpjInput.clear();setName('');setTradeName('');setAddress('');setPhone('');setBusy(false);setNotice('');setProblem(null);props.onSignOut();}
  async function retryCompany(){
    if(current.current||busy||!props.onRetryCompany)return;
    const controller=new AbortController();current.current=controller;setBusy(true);setNotice('');
    try{await props.onRetryCompany(controller.signal);}
    catch{if(current.current===controller&&!controller.signal.aborted)setNotice('Ainda não foi possível confirmar a solicitação. Seu pedido não foi substituído.');}
    finally{if(current.current===controller){current.current=null;setBusy(false);}}
  }
  async function moreCompanies(){
    if(current.current||busy||props.loading||!props.onMoreCompanies)return;const controller=new AbortController();current.current=controller;setBusy(true);setNotice('');
    try{await props.onMoreCompanies(controller.signal);}catch{if(current.current===controller&&!controller.signal.aborted)setNotice('Não foi possível carregar mais empresas. Tente novamente.');}
    finally{if(current.current===controller){current.current=null;setBusy(false);}}
  }
  function button(title:string,onPress:()=>void,secondary=false,allowDuringBusy=false,blocked=false){const disabled=(busy&&!allowDuringBusy)||blocked;return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.button,secondary&&s.secondary,disabled&&s.disabled]}><Text style={[s.buttonText,secondary&&s.secondaryText]}>{title}</Text></Pressable>;}
  function field(key:RegistrationField,label:string,value:string,onChange:(v:string)=>void,next:RegistrationField|null,options:React.ComponentProps<typeof TextInput>={},trailing?:React.ReactNode){const error=problem?.field===key?problem.error:null;return <View style={s.field}><Text style={s.label}>{label}</Text>{error&&<Text testID={'registration-error-'+key} accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.fieldError}>{error}</Text>}<View style={s.inputFrame}><TextInput ref={node=>{inputs.current[key]=node;}} onFocus={()=>{focusedInput.current=key;requestAnimationFrame(()=>reveal(key));}} onBlur={()=>{if(focusedInput.current===key)focusedInput.current=null;if(key==='cnpj')cnpjInput.finish();if(key==='cpf')cpfInput.finish();}} accessibilityLabel={label} accessibilityHint={error??undefined} aria-invalid={!!error} value={value} onChangeText={v=>{onChange(v);if(problem?.field===key)setProblem(null);setNotice('');}} editable={!busy} style={[s.input,key==='password'&&s.passwordInput,error&&s.invalidInput]} autoCorrect={false} returnKeyType={next?'next':'done'} submitBehavior="submit" onSubmitEditing={()=>{if(busy)return;if(next)inputs.current[next]?.focus();else void submit();}} {...options}/>{trailing}</View></View>;}
  const [showHistory,setShowHistory]=useState(false);
  const companyAllowed=profileAllowsMembership(props.profile);
  const hasCurrentCompany=companies.some(company=>company.state!=='rejected');
  const canResume=(company:CompanyStatus,index:number)=>{
    const id=props.companyRequestIds?.[index];
    return companyAllowed&&!!id&&props.connectedPending&&!!props.onContinueCompany&&company.state==='pending'&&
      company.representation==='unconfirmed'&&props.companyRegistryRequestIds?.includes(id);
  };
  const companyRow=(company:CompanyStatus,index:number)=><View key={props.companyRequestIds?.[index]??index} style={s.card}><Text style={s.label}>{company.name}</Text><Text style={s.body}>Solicitação da empresa: {states[company.state]}</Text><Text style={s.body}>Representação: {company.representation==='confirmed'?'Confirmada':company.representation==='disputed'?'Requer análise':'Ainda não confirmada'}</Text>
        {companyAllowed&&props.connectedPending&&company.state==='pending'&&<View testID="company-pending-next-step" accessibilityLiveRegion="polite" style={s.pendingNextStep}>{props.companyRequestIds?.[index]&&props.companyRegistryRequestIds?.includes(props.companyRequestIds[index]!)?<><Text style={s.body}>Pedido salvo. A empresa ainda não está ativa. Continue para conferir ou corrigir a razão social.</Text>{canResume(company,index)&&button('Continuar cadastro de '+company.name,()=>props.onContinueCompany!(props.companyRequestIds![index]!))}</>:<><Text style={s.body}>A liberação de novos cadastros ainda não está disponível nesta versão de teste.</Text><Text style={s.body}>Para testar vínculos e chat, use a conta de teste disponibilizada.</Text><Text style={s.body}>Atualizar andamento consulta o estado salvo. Você pode sair e entrar depois para acompanhar esta mesma solicitação.</Text><Text style={s.body}>O chat depende de cadastro, empresa e vínculo autorizados. O recebimento desta solicitação ainda não libera esse acesso.</Text></>}</View>}
        {company.state==='rejected'&&company.representation==='unconfirmed'&&props.onChooseCompanyCorrection&&props.companyRequestIds?.[index]&&companyAllowed&&button('Corrigir dados de '+company.name,()=>props.onChooseCompanyCorrection!(props.companyRequestIds![index]!),true)}
        {company.state==='pending'&&company.representation==='unconfirmed'&&props.onChooseCompanyWithdrawal&&props.companyRequestIds?.[index]&&props.profile?.kind==='profile'&&props.profile.state!=='rejected'&&props.profile.identity!=='disputed'&&button('Desistir da solicitação de '+company.name,()=>props.onChooseCompanyWithdrawal!(props.companyRequestIds![index]!),true)}
      </View>;
  const companyForm=props.stage==='company'||props.stage==='company-correction';
  const passwordField=(label:string,isNew:boolean)=>field('password',label,password,setPassword,null,{secureTextEntry:!passwordVisible,autoCapitalize:'none',autoComplete:isNew?'new-password':'current-password',onSelectionChange:event=>{passwordSelection.current=event.nativeEvent.selection;}},
        <Pressable testID="password-visibility" accessibilityRole="button" accessibilityLabel={passwordVisible?'Ocultar senha':'Mostrar senha'} accessibilityState={{disabled:busy}} disabled={busy} onPress={togglePassword} style={[s.passwordToggle,busy&&s.disabled]}>
          <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={s.eyeFrame}><View style={s.eyeOutline}><View style={s.eyePupil}/></View>{passwordVisible&&<View style={s.eyeSlash}/>}</View>
        </Pressable>);
  return <KeyboardAvoidingView testID={'registration-'+props.scopeKey} style={s.page} behavior={Platform.OS==='ios'?'padding':undefined}><View ref={viewport} collapsable={false} style={s.page}><ScrollView ref={scroll} contentOffset={{x:0,y:0}} contentContainerStyle={[s.content,companyForm&&{gap:10,paddingTop:16},{paddingBottom:40+keyboardInset}]} keyboardShouldPersistTaps="handled" scrollEventThrottle={16} onScroll={event=>{scrollOffset.current=event.nativeEvent.contentOffset.y;}} onContentSizeChange={()=>{if(Platform.OS!=='web'&&Keyboard.metrics()&&focusedInput.current)requestAnimationFrame(()=>{if(focusedInput.current)reveal(focusedInput.current);});}}>
    {!companyForm&&<View style={[s.brandBlock,{flexDirection:'row',alignItems:'center',gap:8}]}>
      <Image source={require('../assets/resicheck-icon-round.png')} accessible={false} style={{width:48,height:48}}/>
      <View style={{flex:1}}><Text style={s.brand}>ResiCheck Connect</Text><Text style={s.slogan}>Empresas ao seu alcance.</Text></View>
    </View>}
    {!(companyForm&&Platform.OS==='web'&&props.submitAndCheck)&&<Text accessibilityRole="header" style={s.title}>{labels[props.stage]}</Text>}{props.stage==='login'&&<Text style={s.intro}>Entre para conversar com suas empresas.</Text>}{props.stage==='signup'&&!props.signupOutcome&&<Text style={s.intro}>Use seu e-mail pessoal. Se já criou uma conta, toque em Já tenho conta.</Text>}
    {props.stage==='signup'&&props.signupOutcome&&<>
      <Text testID="signup-receipt" accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}>{props.signupOutcome==='submitted'?signupReceipt:signupUncertain}</Text>
      {button('Ir para entrar',()=>props.onStage('login'),true)}
      {props.onRestartSignup&&button('Nova solicitação',props.onRestartSignup,true)}
    </>}
    {authFeedback&&<Text testID="registration-auth-notice" accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}>{authFeedback}</Text>}
    {(props.stage==='login'||(props.stage==='signup'&&!props.signupOutcome))&&<>
      {field('email','E-mail',email,setEmail,'password',{keyboardType:'email-address',autoCapitalize:'none',autoComplete:'email'})}
      {passwordField('Senha',props.stage==='signup')}
      {recoverable&&button('Tentar recuperar entrada',()=>{setPassword('');setPasswordVisible(false);setProblem(null);setNotice('');Keyboard.dismiss();props.restoreSession!.retry();},true)}
      {button(props.stage==='signup'?'Criar conta':'Entrar',()=>{void submit();})}
      {props.stage==='login'&&props.onForgotPassword&&button('Esqueci minha senha',()=>props.onStage('forgot-password'),true)}
      {button(props.stage==='signup'?'Já tenho conta':'Criar uma conta',()=>props.onStage(props.stage==='signup'?'login':'signup'),true)}
      {props.connectedPending && props.stage==='login' && Platform.OS==='android' &&
        button('Primeiro acesso administrativo',()=>{void Linking.openURL('https://connect.resicheck.com.br/primeiro-acesso-adm/').catch(()=>setNotice('Não foi possível abrir o Connect no navegador.'));},true)}
    </>}
    {!!props.resetNotice&&<Text testID="password-reset-notice" accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}>{props.resetNotice}</Text>}
    {props.stage==='forgot-password'&&<>
      <Text style={s.body}>Informe o e-mail da sua conta. Vamos enviar um código para você criar outra senha.</Text>
      {field('email','E-mail',email,setEmail,null,{keyboardType:'email-address',autoCapitalize:'none',autoComplete:'email'})}
      {button('Enviar código',()=>{void submit();})}
      {button('Já tenho um código',()=>{const checked=validateEmail(email);if(!checked.ok){invalid(checked);return;}props.onHaveCode?.(checked.value);},true)}
    </>}
    {props.stage==='reset-password'&&(props.resetStep==='changed'
      ?<Text testID="password-changed" accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}>Senha alterada. Entre com a nova senha. Nos outros aparelhos, será preciso entrar de novo.</Text>
      :<>
        {props.resetStep==='password'?<Text style={s.body}>Código confirmado. Escolha a nova senha.</Text>
          :field('code','Código recebido por e-mail',code,setCode,'password',{keyboardType:'number-pad',autoComplete:'one-time-code',maxLength:20})}
        {passwordField('Nova senha',true)}
        {button('Salvar nova senha',()=>{void submit();})}
        {button('Pedir outro código',()=>props.onStage('forgot-password'),true)}
      </>)}
    {(props.stage==='forgot-password'||props.stage==='reset-password')&&button(props.resetStep==='changed'?'Ir para entrar':'Voltar para entrar',()=>props.onStage('login'),props.resetStep!=='changed')}
    {props.stage==='login'&&<ConnectVersionFooter/>}
    {(props.stage==='profile'||props.stage==='profile-correction')&&<>
      <Text style={s.body}>{props.stage==='profile'?'E-mail confirmado. Informe o nome que as pessoas verão nas conversas e o seu CPF. Cada CPF pode ter uma conta. O CPF não aparece para outras pessoas.':'A checagem dos dígitos do CPF confere apenas o formato.'}</Text>
      {field('name','Nome',name,setName,'cpf',{autoComplete:'name'})}
      {field('cpf','CPF',cpfInput.text,cpfInput.change,null,{keyboardType:'number-pad',autoComplete:'off',placeholder:'000.000.000-00',
        ...(Platform.OS==='android'?{}:{selection:cpfInput.selection,onPressIn:cpfInput.beginSelection,onSelectionChange:event=>cpfInput.select(event.nativeEvent.selection)})})}
      {button(props.stage==='profile-correction'?'Reenviar dados':'Criar minha conta',()=>{void submit();},false,false,recoveryNeeded)}
      {props.stage==='profile-correction'&&button('Voltar sem enviar',()=>props.onStage('status'),true)}
    </>}
    {(props.stage==='company'||props.stage==='company-correction')&&<>
      {props.stage==='company'&&props.afterCompanyWithdrawal&&<Text accessibilityRole="alert" style={s.notice}>Pedido cancelado. Para começar de novo, informe o CNPJ.</Text>}
      {props.stage==='company-correction'&&<Text style={s.body}>Confira os dados do pedido anterior e informe o CNPJ para uma nova conferência.</Text>}
      <Text style={s.body}>{props.onCompanyPreview?'Digite ou cole o CNPJ. Vamos buscar a razão social para você.':'Digite o CNPJ e a razão social da empresa.'}</Text>
      {field('cnpj','CNPJ',cnpjInput.text,v=>editCompany('cnpj',v),'name',{autoCapitalize:'characters',autoComplete:'off',placeholder:'00.000.000/0000-00',
        ...(Platform.OS==='android'?{}:{selection:cnpjInput.selection,onPressIn:cnpjInput.beginSelection,onSelectionChange:event=>cnpjInput.select(event.nativeEvent.selection)})})}
      {previewBusy&&<View accessibilityRole="progressbar" accessibilityLabel="Buscando dados do CNPJ" accessibilityState={{busy:true}}><ActivityIndicator color="#185C45"/><Text style={s.body}>Buscando dados do CNPJ…</Text></View>}
      {invalidCnpj&&!problem&&<Text accessibilityRole="alert" style={s.fieldError}>Confira o CNPJ. Os números finais não conferem.</Text>}
      {!!previewNotice&&<Text testID="company-preview-notice" accessibilityLiveRegion="polite" style={official?s.body:s.notice}>{previewNotice}</Text>}
      {previewNotice&&!official&&props.onCompanyPreview?button('Buscar novamente',()=>{void previewCompany();},true,false,previewBusy):null}
      {field('name','Razão social',name,v=>editCompany('name',v),'tradeName',{placeholder:'Nome oficial da empresa'})}
      {differentName&&<>
        <Text accessibilityLiveRegion="polite" style={s.notice}>O nome encontrado para esse CNPJ é {official}. Confira o número ou use esse nome.</Text>
        {button('Usar razão social do CNPJ',()=>{editCompany('name',official!);setProblem(null);},true)}
      </>}
      {official&&!differentName&&name!==official&&<Text accessibilityLiveRegion="polite" style={s.body}>Vamos usar a grafia do cadastro oficial: {official}</Text>}
      {field('tradeName','Nome fantasia (opcional)',tradeName,setTradeName,contacts?'address':null,{maxLength:160,placeholder:'Nome que aparece nas conversas'})}
      {!contacts&&!!(address||phone)&&<Text style={s.body}>{[address,phone].filter(Boolean).join(' · ')}</Text>}
      {button(contacts?'Ocultar endereço e telefone':(address||phone)?'Editar endereço e telefone':'Adicionar endereço e telefone (opcional)',()=>setShowContacts(!contacts),true)}
      {contacts&&<>
        {field('address','Endereço (opcional)',address,v=>editCompany('address',v),'phone')}
        {field('phone','Telefone (opcional)',phone,v=>editCompany('phone',v),null,{keyboardType:'phone-pad'})}
      </>}
      {props.stage==='company'&&companies.some(company=>company.state==='rejected')&&<Text style={s.body}>Já fez um pedido com este CNPJ? Volte e abra o histórico para corrigir o pedido anterior.</Text>}
      {button(props.submitAndCheck?'Enviar e conferir CNPJ':props.stage==='company-correction'?'Reenviar solicitação':'Enviar solicitação',()=>{void submit();},false,false,recoveryNeeded||previewBusy||differentName)}
      {button('Voltar sem enviar',()=>props.onStage('status'),true)}
    </>}
    {(props.stage==='withdraw-profile'||props.stage==='withdraw-company')&&<>
      <Text style={s.body}>{props.stage==='withdraw-company'?props.selectedCompany?.name:'Seu cadastro ainda está em análise.'}</Text>
      <Text style={s.body}>{props.stage==='withdraw-profile'
        ?'Ao desistir do seu cadastro, você também encerra todas as solicitações de empresa que ainda estão em análise, inclusive as que não aparecem nesta página. Isso não exclui sua conta.'
        :'O pedido será encerrado. Você poderá começar do zero com o mesmo CNPJ. O novo pedido passará por outra conferência. Sua conta e as empresas ativas não mudam.'}</Text>
      {button('Confirmar desistência',()=>{void submit();},false,false,recoveryNeeded)}
      {button('Manter solicitação',()=>props.onStage('status'),true)}
    </>}
    {props.stage==='status'&&<>
      {companies.map((company,index)=>canResume(company,index)?companyRow(company,index):null)}
      {!props.profile?<Text style={s.body}>{props.loading?'Buscando seus dados…':'Não foi possível carregar seus dados. Toque em Atualizar andamento antes de enviar outro pedido.'}</Text>:props.profile.kind==='not_started'?<>
        <Text style={s.body}>Você ainda não enviou seus dados.</Text>{button('Preencher meus dados',()=>props.onStage('profile'),true)}
      </>:<>
        <Text style={s.body}>{props.profile.name}</Text><Text style={s.body}>Cadastro: {states[props.profile.state]}</Text>
        {props.profile.verified?<IdentityBadge/>:<Text style={s.body}>{props.profile.identity==='disputed'?'Identidade em análise':'Identidade sem verificação'}</Text>}
        {props.profile.state==='rejected'&&props.profile.identity!=='disputed'&&props.onResubmitProfile&&button('Corrigir meus dados',()=>props.onStage('profile-correction'),true)}
        {props.profile.state==='pending'&&props.profile.identity!=='disputed'&&props.onWithdrawProfile&&button('Desistir deste cadastro',()=>props.onStage('withdraw-profile'),true)}
        {!companyAllowed&&<Text testID="company-access-notice" accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}>
          {props.profile.state==='rejected'&&props.profile.identity!=='disputed'&&props.onResubmitProfile
            ?'Antes de cadastrar uma empresa, toque em Corrigir meus dados.'
            :'O cadastro de empresas e a busca por CNPJ estão indisponíveis para sua conta. Toque em Atualizar andamento. Se o aviso continuar, fale com a equipe do Connect.'}
        </Text>}
        {companyAllowed&&!props.companySubmissionUncertain&&button(hasCurrentCompany?'Cadastrar outra empresa':'Cadastrar uma empresa',()=>props.onStage('company'),true,false,!!props.loading)}
        {companyAllowed&&props.companySubmissionRejected&&<Text accessibilityRole="alert" style={s.notice}>Não foi possível enviar o pedido. Toque em Atualizar andamento. Se já houver um pedido em análise, continue nele. Se foi recusado, abra o histórico e toque em Corrigir dados.</Text>}
        {companyAllowed&&props.companySubmissionUncertain&&<View accessibilityLiveRegion="polite" style={s.pendingNextStep}><Text style={s.body}>A confirmação do último envio não chegou. Atualize o andamento ou tente confirmar o mesmo pedido antes de cadastrar outra empresa.</Text>{props.onRetryCompany&&button('Tentar confirmar o mesmo pedido',()=>{void retryCompany();},true,false,!!props.loading)}</View>}
      </>}
      {companies.map((company,index)=>company.state==='rejected'||canResume(company,index)?null:companyRow(company,index))}
      {companies.some(company=>company.state==='rejected')&&<>
        {button(showHistory?'Fechar histórico de solicitações':'Histórico de solicitações encerradas',()=>setShowHistory(!showHistory),true)}
        {showHistory&&companies.map((company,index)=>company.state==='rejected'?companyRow(company,index):null)}
      </>}
      {props.hasMoreCompanies&&button('Carregar mais empresas',()=>{void moreCompanies();},true,false,!!props.loading)}
      {companyAllowed&&<Text style={s.body}>Para acessar as conversas, abra Empresas e confira seus vínculos.</Text>}
      {button('Atualizar andamento',()=>{void submit();})}
    </>}
    {busy&&<ActivityIndicator accessibilityLabel="Aguarde, estamos salvando" color="#185C45"/>}
    {props.statusNotice&&!(props.stage==='status'&&!props.profile)&&<Text accessibilityLiveRegion="polite" style={s.notice}>{props.statusNotice==='loading'?'Consultando seu andamento.':'Não foi possível consultar seu andamento. Tente atualizar.'}</Text>}
    {refused&&!busy&&!problem&&<Text testID="profile-refused" accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}>{profileRefusal}</Text>}
    {!!notice&&!refused&&!(props.stage==='signup'&&props.signupOutcome)&&!(props.stage==='status'&&!props.profile&&props.statusNotice)&&<Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
    {recoveryNeeded&&<><Text style={s.body}>Confira o andamento antes de reenviar.</Text>{button('Consultar andamento',()=>{void checkStatus();},true)}</>}
    {!companyForm&&!['login','signup','forgot-password','reset-password'].includes(props.stage)&&button('Sair',leave,true,true)}
    <Text style={s.test}>{props.connectedPending?'Versão de testes • use somente dados fictícios.':'Prévia isolada • use somente dados fictícios. Sem conexão ao servidor.'}</Text>
  </ScrollView></View></KeyboardAvoidingView>;
}
const s=StyleSheet.create({page:{flex:1,backgroundColor:'#FFFFFF'},content:{padding:24,paddingBottom:40,gap:16,width:'100%',maxWidth:560,alignSelf:'center'},brandBlock:{paddingTop:12,paddingBottom:20,gap:5},brand:{color:'#18372C',fontSize:23,lineHeight:31,fontWeight:'700',letterSpacing:-.4},slogan:{fontSize:14,lineHeight:22,color:'#52675A'},intro:{fontSize:16,lineHeight:24,color:'#52675A',marginTop:-8,marginBottom:8},test:{fontSize:12,color:'#62736A',lineHeight:19,marginTop:20},title:{fontSize:28,lineHeight:36,fontWeight:'700',color:'#18372C'},body:{fontSize:16,lineHeight:25,color:'#263E31'},field:{gap:6},inputFrame:{position:'relative'},passwordInput:{paddingRight:62},passwordToggle:{position:'absolute',right:2,top:2,width:48,height:48,alignItems:'center',justifyContent:'center',borderRadius:12},eyeFrame:{width:24,height:24,alignItems:'center',justifyContent:'center'},eyeOutline:{width:23,height:15,borderWidth:1.7,borderColor:'#41564B',borderRadius:12,alignItems:'center',justifyContent:'center'},eyePupil:{width:6,height:6,borderRadius:3,backgroundColor:'#41564B'},eyeSlash:{position:'absolute',width:26,height:2,backgroundColor:'#41564B',transform:[{rotate:'-45deg'}]},pendingNextStep:{gap:8,paddingTop:8},label:{fontSize:16,fontWeight:'600',color:'#263E31'},input:{backgroundColor:'#FFFFFF',borderColor:'#B7C9BF',borderWidth:1,borderRadius:12,minHeight:52,paddingHorizontal:14,paddingVertical:12,fontSize:16,lineHeight:24,color:'#18372C'},button:{backgroundColor:'#185C45',borderRadius:12,minHeight:52,paddingHorizontal:18,paddingVertical:14,alignItems:'center',justifyContent:'center'},secondary:{backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#CCDCD2'},disabled:{opacity:0.6},buttonText:{fontSize:16,fontWeight:'600',color:'#FFFFFF',textAlign:'center'},secondaryText:{color:'#185C45'},fieldError:{fontSize:15,lineHeight:23,color:'#8F2424'},invalidInput:{borderColor:'#A32A2A',borderWidth:2},notice:{fontSize:16,lineHeight:25,color:'#344D3D'},card:{padding:18,gap:10,borderRadius:12,borderWidth:1,borderColor:'#DCE6DF',backgroundColor:'#F5F9F6'}});
