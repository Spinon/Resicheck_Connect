import React,{useEffect,useRef,useState} from 'react';
import {Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {AdminPanelButton as Button} from './MembershipAdminView.tsx';

export type Category='bug'|'suggestion';
type Draft={p_request:string;p_category:Category;p_subject:string|null;p_description:string};
type Row={id:string;category:Category;is_read:boolean;resolved:boolean};
type Detail=Row&{subject:string|null;description:string;can_triage?:boolean};
type Filters={query:string;category:Category|null;read:boolean|null;resolved:boolean|null};
const allReports:Filters={query:'',category:null,read:null,resolved:null};
type Action='unread'|'resolve'|'reopen';
export type FeedbackPort={
  submit:(draft:Draft)=>Promise<{id:string;category:Category}>;
  list:(before:string|null,filters:Filters)=>Promise<{rows:Row[];next:string|null;unread:number}>;
  open:(id:string)=>Promise<Detail>;
  triage:(id:string,action:Action)=>Promise<Pick<Row,'id'|'is_read'|'resolved'>>;
};
const categoryName={bug:'Bug',suggestion:'Sugestão'};
const layout={padding:18,gap:12};
const input={borderWidth:1,borderColor:'#768C80',borderRadius:8,padding:10,minHeight:44};
export function FeedbackForm({submit,createId}:{submit:FeedbackPort['submit'];createId:()=>string}){
  const [category,setCategory]=useState<Category>('bug'),[subject,setSubject]=useState(''),[description,setDescription]=useState('');
  const [sent,setSent]=useState<Category|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const attempt=useRef<Draft|null>(null),locked=useRef(false);
  async function send(){
    if(locked.current||!description.trim())return;
    locked.current=true;setBusy(true);setError(false);
    try{
      const prior=attempt.current;
      const draft=prior&&prior.p_category===category&&prior.p_subject===(subject.trim()||null)&&prior.p_description===description.trim()
        ?prior:{p_request:createId(),p_category:category,p_subject:subject.trim()||null,p_description:description.trim()};
      attempt.current=draft;
      const receipt=await submit(draft);
      if(!receipt.id||receipt.category!==category)throw Error();
      setSent(receipt.category);
    }catch{setError(true);}finally{locked.current=false;setBusy(false);}
  }
  if(sent)return <View style={layout}><Text accessibilityRole="header">{sent==='bug'?'Bug enviado':'Sugestão enviada'}</Text></View>;
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={layout}>
    <Text accessibilityRole="header">Enviar feedback</Text>
    <Text>Apenas administradores autorizados da plataforma podem ler este relato.</Text>
    {(['bug','suggestion'] as const).map(k=><Button key={k} label={categoryName[k]} icon="check" disabled={busy}
      selected={category===k} press={()=>setCategory(k)}/>)}
    <Text>Assunto (opcional, até 160 caracteres)</Text>
    <TextInput accessibilityLabel="Assunto" style={input} editable={!busy} maxLength={160} value={subject} onChangeText={setSubject}/>
    <Text>Descrição (obrigatória, até 1.000 caracteres)</Text>
    <TextInput accessibilityLabel="Descrição" style={input} editable={!busy} multiline maxLength={1000} value={description} onChangeText={setDescription}/>
    {error&&<Text accessibilityLiveRegion="polite">Envio não confirmado. Tente novamente.</Text>}
    <Button label="Enviar feedback" icon="check" disabled={busy||!description.trim()} press={send}/>
  </ScrollView>;
}
const status=(row:Pick<Row,'is_read'|'resolved'>)=>(row.is_read?'Lido':'Não lido')+' · '+(row.resolved?'Resolvido':'Na fila');
type InboxPort=Pick<FeedbackPort,'list'|'open'|'triage'>;
function FilterChoices<T extends Category|boolean|null>({label,value,options,change}:{label:string;value:T;
  options:ReadonlyArray<readonly [string,T]>;change:(value:T)=>void}){
  return <View style={{gap:4}}><Text>{label}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
    {options.map(([name,option])=><Pressable key={name} accessibilityRole="button" accessibilityLabel={label+' · '+name}
      accessibilityState={{selected:value===option}} onPress={()=>change(option)}
      style={{padding:10,minHeight:44,borderRadius:8,justifyContent:'center',backgroundColor:value===option?'#185C45':'#E7EFE9'}}>
      <Text style={{color:value===option?'white':'#18372C'}}>{name}</Text></Pressable>)}
  </View></View>;
}
function FilterBar({active,apply}:{active:Filters;apply:(filters:Filters)=>void}){
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState(active);
  const filtered=!!active.query||active.category!==null||active.read!==null||active.resolved!==null;
  function commit(filters:Filters){
    setEditing(false);
    const query=filters.query.trim();
    if(active.query!==query||active.category!==filters.category||active.read!==filters.read||active.resolved!==filters.resolved)
      apply({...filters,query});
  }
  return <View style={{gap:8}}><Button label={filtered?'Editar filtros':'Buscar e filtrar'} icon="search"
    press={()=>{setDraft(active);setEditing(!editing);}}/>
    {editing&&<><TextInput accessibilityLabel="Buscar no assunto ou na descrição" placeholder="Buscar no assunto ou na descrição"
      value={draft.query} onChangeText={query=>setDraft({...draft,query})} maxLength={160} style={input}/>
      <FilterChoices<Category|null> label="Categoria" value={draft.category} options={[['Todas',null],['Bug','bug'],['Sugestão','suggestion']]}
        change={category=>setDraft({...draft,category})}/>
      <FilterChoices<boolean|null> label="Situação" value={draft.resolved} options={[['Todas',null],['Na fila',false],['Resolvido',true]]}
        change={resolved=>setDraft({...draft,resolved})}/>
      <FilterChoices<boolean|null> label="Leitura" value={draft.read} options={[['Todas',null],['Não lido',false],['Lido',true]]}
        change={read=>setDraft({...draft,read})}/>
      <Button label="Aplicar filtros" icon="check" press={()=>commit(draft)}/></>}
    {filtered&&<Button label="Limpar filtros" icon="back" press={()=>commit(allReports)}/>}
  </View>;
}
export function FeedbackInbox({port}:{port:InboxPort}){
  const [filters,setFilters]=useState(allReports);
  // Each applied query owns its cursor, rows and pending responses.
  return <InboxResults key={JSON.stringify(filters)} port={port} filters={filters} apply={setFilters}/>;
}
function InboxResults({port,filters,apply}:{port:InboxPort;filters:Filters;apply:(filters:Filters)=>void}){
  const [rows,setRows]=useState<Row[]>([]),[detail,setDetail]=useState<Detail|null>(null);
  const [busy,setBusy]=useState(true),[error,setError]=useState(false),[refresh,setRefresh]=useState(0);
  const [next,setNext]=useState<string|null>(null),[unread,setUnread]=useState<number|null>(null);
  const [loadingMore,setLoadingMore]=useState(false);
  const locked=useRef(false);
  function forget(){
    setRows([]);setNext(null);setUnread(null);setDetail(null);
  }
  useEffect(()=>{
    let live=true;setBusy(true);setError(false);forget();
    port.list(null,filters).then(page=>{if(live){setRows(page.rows);setNext(page.next);setUnread(page.unread);}}).catch(()=>{if(live)setError(true);})
      .finally(()=>{if(live)setBusy(false);});
    return ()=>{live=false;};
  },[port,refresh,filters]);
  async function older(){
    if(!next||locked.current)return;
    locked.current=true;setLoadingMore(true);
    try{
      const page=await port.list(next,filters);
      setRows(previous=>[...previous,...page.rows]);setNext(page.next);setUnread(page.unread);
    }catch{forget();setError(true);}finally{locked.current=false;setLoadingMore(false);}
  }
  async function choose(id:string,action?:Action){
    if(locked.current || (action && (detail?.id!==id || detail.can_triage!==true)))return;
    locked.current=true;setBusy(true);setError(false);
    try{
      if(action){await port.triage(id,action);setDetail(null);setRefresh(n=>n+1);}
      else setDetail(await port.open(id));
    }catch{forget();setError(true);}finally{locked.current=false;setBusy(false);}
  }
  return <ScrollView contentContainerStyle={layout}><Text accessibilityRole="header">Feedback recebido</Text>
    {!error&&!detail&&<FilterBar active={filters} apply={apply}/>}
    {error?<><Text>Caixa indisponível para esta sessão.</Text><Button label="Tentar novamente" icon="refresh" press={()=>setRefresh(n=>n+1)}/></>:
      busy?<Text>Carregando…</Text>:detail?<><Text>{categoryName[detail.category]}</Text><Text>{status(detail)}</Text>
        {detail.subject&&<Text>{detail.subject}</Text>}<Text>{detail.description}</Text>
        {detail.can_triage===true&&<>
          <Button label={detail.resolved?'Reabrir':'Resolver'} icon="check" press={()=>choose(detail.id,detail.resolved?'reopen':'resolve')}/>
          <Button label="Marcar como não lido" icon="back" press={()=>choose(detail.id,'unread')}/>
        </>}
        <Button label="Voltar à caixa" icon="back" press={()=>setRefresh(n=>n+1)}/></>:
      <><Text>{'Não lidos: '+unread}</Text>{rows.map(row=><Button key={row.id} label={categoryName[row.category]+' · '+status(row)} icon="search" press={()=>choose(row.id)}/>)}
        {rows.length===0&&<Text>Nenhum relato encontrado.</Text>}
        {next&&<Button label="Carregar mais antigos" icon="search" disabled={loadingMore} press={older}/>}</>}
  </ScrollView>;
}
