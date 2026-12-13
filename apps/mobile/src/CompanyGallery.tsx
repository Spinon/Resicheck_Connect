import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {Image,Keyboard,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import type {CompanyPublic} from '../../../packages/chat-client/src/membership-directory.ts';
import type {GalleryPage,ImageRow} from './company-image-page.ts';
import {messageCalendar} from './message-calendar.ts';
import {ConnectIcon} from './ConnectIcon.tsx';
import {ConversationIdentity} from './ConversationIdentity.tsx';
import {MediaWindow} from './MediaWindow.tsx';
import {useMediaPrivacy} from './MediaPrivacy.tsx';
import {PrivateImageMessage,type ImageMessageFactory} from './PrivateImageMessage.tsx';

type Page=GalleryPage & {
  allowed:(id:string)=>boolean;
  thumbnail:(id:string,signal:AbortSignal)=>Promise<string|null>;
  reader:ImageMessageFactory;
};
export type CompanyGallery={
  current:()=>boolean;
  subscribe:(fn:()=>void)=>()=>void;
  page:(before:number|null,signal:AbortSignal)=>Promise<Page>;
};
export type ChatCompany={company:CompanyPublic;gallery:CompanyGallery};

export function CompanyHeading({info,children}:{info:ChatCompany;children:React.ReactNode}){
  const {gallery,company}=info;
  const [opened,setOpened]=useState<CompanyGallery|null>(null);
  const available=useSyncExternalStore(gallery.subscribe,gallery.current,()=>false);
  const {view}=useMediaPrivacy();
  const visible=available && view.mediaVisible && opened===gallery;
  useEffect(()=>{if(!visible)setOpened(null);},[visible,gallery]);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={'Informações de '+company.name}
      accessibilityHint="Dados da empresa e imagens da conversa" style={s.trigger}
      onPress={()=>{if(gallery.current()){Keyboard.dismiss();setOpened(gallery);}}}>
      {children}
      <ConnectIcon name="arrow" size={16} color="#476D63"/>
    </Pressable>
    {visible&&<CompanyPanel info={info} dismiss={()=>setOpened(null)}/>}
  </>;
}

const filters=['Todas','Enviadas','Recebidas'] as const;
function CompanyPanel({info:{company,gallery},dismiss}:{info:ChatCompany;dismiss:()=>void}){
  const [before,setBefore]=useState<number|null>(null);
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<{cursor:number|null;page:Page|null}>();
  const [filter,setFilter]=useState<typeof filters[number]>('Todas');
  const [selected,setSelected]=useState<string|null>(null);
  useEffect(()=>{
    const request=new AbortController();
    gallery.page(before,request.signal).then(page=>{
      if(!request.signal.aborted && gallery.current())setResult({cursor:before,page});
    }).catch(()=>{if(!request.signal.aborted)setResult({cursor:before,page:null});});
    return ()=>request.abort();
  },[gallery,before,retry]);
  const page=result?.cursor===before?result.page:undefined;
  const allowed=useSyncExternalStore(gallery.subscribe,
    ()=>page?.images.map(row=>page.allowed(row.id)?'1':'0').join('')??'',()=>'');
  const visible=page?.images.filter((_,index)=>allowed[index]==='1')??[];
  const images=visible.filter(row=>filter==='Todas'||(row.senderRole==='patient')===(filter==='Enviadas'));
  const opened=selected&&visible.find(row=>row.id===selected);
  useEffect(()=>{if(!opened)setSelected(null);},[opened]);
  const back=()=>opened?setSelected(null):dismiss();
  const go=(cursor:number|null)=>{setResult(undefined);setBefore(cursor);setRetry(n=>n+1);};
  const backTitle=opened?'Voltar às imagens':'Voltar à conversa';
  return <MediaWindow visible onClose={back} priority={5}>
    <View style={s.scrim}>
      <View style={s.sheet}>
        <Pressable accessibilityRole="button" onPress={back} accessibilityLabel={backTitle} style={s.bar}>
          <ConnectIcon name="back" color="#006B52"/><Text style={s.link}>{backTitle}</Text>
        </Pressable>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <View style={s.identity}>
            <ConversationIdentity kind="company" name={company.name} size={56}/>
            <View style={s.grow}>
              <Text accessibilityRole="header" style={s.title}>{company.name}</Text>
              <Text style={s.muted}>Sua conversa com a empresa</Text>
            </View>
          </View>
          {opened&&page?<View style={s.viewer}>
            <Text style={s.heading}>{direction(opened)}</Text>
            <Text style={s.muted}>{messageCalendar(opened.acceptedAt)?.accessible}</Text>
            <PrivateImageMessage key={opened.id} factory={page.reader} messageId={opened.id} visible/>
          </View>:<>
            <Field label="Razão social" value={company.legalName??company.name}/>
            {company.address.trim()?<Field label="Endereço" value={company.address}/>:null}
            {company.phone.trim()?<Field label="Telefone" value={company.phone}/>:null}
            <Text accessibilityRole="header" style={s.heading}>Imagens da conversa</Text>
            <View style={s.filters}>
              {filters.map(label=><Pressable key={label} accessibilityRole="button"
                accessibilityState={{selected:filter===label}} onPress={()=>setFilter(label)}
                style={[s.chip,filter===label&&s.active]}>
                <Text style={filter===label?s.onActive:s.link}>{label}</Text>
              </Pressable>)}
            </View>
            {page===undefined?<Text accessibilityLiveRegion="polite" style={s.muted}>Carregando imagens…</Text>
              :page===null?<><Text accessibilityRole="alert" style={s.muted}>Não foi possível consultar as imagens.</Text>
                <Action label="Tentar novamente" onPress={()=>go(before)}/></>
              :<>
                {!images.length&&<Text style={s.muted} accessibilityLiveRegion="polite">
                  {before!==null||page.nextBefore!==null?'Nenhuma imagem neste trecho da conversa.':'Nenhuma imagem nesta seleção.'}
                </Text>}
                {images.map(row=>{
                  const date=messageCalendar(row.acceptedAt)?.accessible;
                  return <Pressable key={row.id} accessibilityRole="button" style={s.row}
                    accessibilityLabel={direction(row)+', '+date}
                    onPress={()=>{if(page.allowed(row.id))setSelected(row.id);}}>
                    <Thumbnail page={page} id={row.id}/>
                    <View style={s.grow}><Text style={s.name}>{direction(row)}</Text><Text style={s.muted}>{date}</Text></View>
                    <ConnectIcon name="arrow" color="#526F65" size={18}/>
                  </Pressable>;
                })}
                {page.nextBefore!==null&&<Action label="Buscar em mensagens anteriores" onPress={()=>go(page.nextBefore)}/>}
              </>}
            {before!==null&&<Action label="Voltar às mais recentes" onPress={()=>go(null)}/>}
          </>}
        </ScrollView>
      </View>
    </View>
  </MediaWindow>;
}

function Thumbnail({page,id}:{page:Page;id:string}){
  const [hit,setHit]=useState<{page:Page;uri:string}|null>(null);
  useEffect(()=>{
    const request=new AbortController();
    void page.thumbnail(id,request.signal).then(uri=>{
      if(uri&&!request.signal.aborted&&page.allowed(id))setHit({page,uri});
    }).catch(()=>{});
    return ()=>request.abort();
  },[page,id]);
  return hit?.page===page&&page.allowed(id)
    ?<Image accessible={false} source={{uri:hit.uri}} style={s.thumb} onError={()=>setHit(null)}/>
    :<View style={s.thumb}><ConnectIcon name="image" size={24} color="#357967"/></View>;
}
function direction(row:ImageRow){return row.senderRole==='patient'?'Imagem enviada':'Imagem recebida';}
function Field({label,value}:{label:string;value:string}){
  return <View><Text style={s.muted}>{label}</Text><Text selectable style={s.name}>{value}</Text></View>;
}
function Action({label,onPress}:{label:string;onPress:()=>void}){
  return <Pressable accessibilityRole="button" onPress={onPress} style={s.action}><Text style={s.link}>{label}</Text></Pressable>;
}

const s=StyleSheet.create({
 trigger:{flex:1,minWidth:0,minHeight:48,flexDirection:'row',alignItems:'center',gap:5},
 scrim:{flex:1,backgroundColor:'rgba(9,36,32,.35)',alignItems:'flex-end'},
 sheet:{flex:1,width:'100%',maxWidth:500,backgroundColor:'#FFF'},
 bar:{flexDirection:'row',gap:10,alignItems:'center',paddingHorizontal:18,minHeight:60,borderBottomWidth:1,borderColor:'#DFEAE5'},
 body:{padding:20,gap:14,paddingBottom:42},identity:{flexDirection:'row',alignItems:'center',gap:14,paddingBottom:8},
 grow:{flex:1,minWidth:0,gap:3},title:{fontWeight:'700',color:'#122F28',fontSize:23},
 muted:{color:'#50695F',fontSize:14,lineHeight:21},name:{fontSize:16,fontWeight:'500',lineHeight:23,color:'#18342D'},
 heading:{fontWeight:'700',fontSize:19,color:'#12372D',marginTop:8},
 filters:{flexDirection:'row',flexWrap:'wrap',gap:6},chip:{borderRadius:24,minHeight:44,paddingHorizontal:13,justifyContent:'center',backgroundColor:'#EDF6F2'},
 active:{backgroundColor:'#00674F'},onActive:{fontSize:15,fontWeight:'600',color:'white'},
 link:{fontSize:15,fontWeight:'600',color:'#00674F'},action:{justifyContent:'center',minHeight:48},
 row:{flexDirection:'row',alignItems:'center',gap:14,minHeight:72,borderBottomWidth:1,borderColor:'#E5ECE9',paddingBottom:10},
 thumb:{width:56,height:56,borderRadius:12,backgroundColor:'#E4F5ED',alignItems:'center',justifyContent:'center'},
 viewer:{alignItems:'center',gap:12},
});
