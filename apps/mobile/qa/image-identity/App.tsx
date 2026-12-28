import React,{useSyncExternalStore} from 'react';
import {AppState,Platform,Text,View} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {createMembershipRecentBridge} from '../../src/membership-recent-bridge.ts';
import {createNormalConversationImages} from '../../src/normal-conversation-images.ts';
import {createConversationCache} from '../../src/conversation-cache.ts';
import {imageHeaderBounds} from '../../src/image-header-bounds.ts';
import {MediaWindowHost} from '../../src/MediaWindow.tsx';
import {NormalImageComposer} from '../../src/NormalImageComposer.tsx';
import {RecentConversationView} from '../../src/RecentConversationView.tsx';
import type {RecentScrollObservation} from '../../src/recent-scroll-observation.ts';
import type {ImageDescriptor} from '../../../../packages/chat-client/src/image-contract.ts';
import {createId,createPort,createResource,createThumbnail,digest,log,probe,store,type Probe} from './ports';
import {photos} from './photos.generated';

// Real conversation screen, bridge, image owner, codecs and disk cache. Only the
// account, the directory and the server are synthetic. Nothing uses the network.
const id=(n:number)=>'2a710000-0000-4000-8000-'+String(n).padStart(12,'0');
const user=id(1),PER_PLACE=22,ROUNDS=140,SENDS=32,PICKS=6;
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
const schedule=(f:()=>void,ms:number)=>{const t=setTimeout(f,ms);return()=>clearTimeout(t);};
const decode=(text:string)=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
const latency=()=>wait(Math.random()*60);
type Stored={bytes:Uint8Array;descriptor:ImageDescriptor};
type Place={companyId:string;conversationId:string;name:string;items:any[];stored:Map<string,Stored>;uploads:Map<string,any>};
let serial=10000;

async function build(){
 const places:Place[]=[];
 for(let p=0;p<2;p++){
  const place:Place={companyId:id(10+p),conversationId:id(20+p),name:p?'Oficina Sul':'Jardim Norte',items:[],stored:new Map(),uploads:new Map()};
  for(let k=0;k<PER_PLACE;k++){
   const photo=photos[p*PER_PLACE+k],bytes=decode(photo.base64),sequence=p*5000+k+1,messageId=id(1000+p*100+k),size=imageHeaderBounds(bytes,'image/png')!;
   place.stored.set(messageId,{bytes,descriptor:{companyId:place.companyId,conversationId:place.conversationId,messageId,attachmentId:id(3000+p*100+k),sha256:await digest(bytes),byteLength:bytes.length,mime:'image/png',...size,mode:'original'}});
   place.items.push(row(place,messageId,sequence,k%3===0));probe.expect('recent-message-'+sequence,photo.colour);
  }
  places.push(place);
 }
 let intended:readonly number[]=[],foreground=AppState.currentState==='active',focused=true;
 const queue:{name:string;bytes:Uint8Array}[]=[];
 const listeners=new Set<()=>void>(),emit=()=>{for(const f of [...listeners])f();};
 const subscribe=(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};};
 let auth:any={status:'authenticated',userId:user,companyId:null,companyLoading:false,error:null};
 let members:any={stage:'ready',scopeKey:1,context:null};
 const cache=createConversationCache(store());await cache.bind(user);
 const lease={userId:user,sessionKey:'synthetic-only',close(){},openConversation(){
  const place=places.find(p=>p.companyId===members.context.companyId)!;let active=true;
  const stored=(m:string)=>{const s=place.stored.get(m);if(!s)throw Error('Image unavailable');return s;};
  const receipt=(c:any,attachmentId:string)=>({companyId:c.companyId,conversationId:c.conversationId,senderId:user,clientUploadId:c.clientUploadId,sha256:c.sha256,byteLength:c.byteLength,attachmentId,state:'ready' as const});
  return{active:()=>active,onClose:()=>()=>{},close(){active=false;},rpc:async()=>({data:null,error:{code:'42501'}}),history:async()=>({ok:false}),revalidateAccess:async()=>active,
   messageRemoval:async()=>({companyId:place.companyId,conversationId:place.conversationId,through:'0',latest:'0',hasMore:false,items:[]}),
   readRecent:async(request:any)=>{await latency();const all=place.items.filter(m=>request.before===null||m.sequence<request.before);return{items:all.slice(-25).reverse(),hasOlder:all.length>25};},
   imageTransfer:{active:()=>active,busy:()=>false,
    resolve:async(c:any)=>{await latency();return stored(c.messageId).descriptor;},
    read:async(c:any)=>{await latency();const s=stored(c.messageId);return{descriptor:s.descriptor,bytes:s.bytes.slice()};},
    upload:async(c:any,bytes:Uint8Array)=>{const held=bytes.slice();if(await digest(held)!==c.sha256)throw Error('Digest');const attachmentId=id(++serial);place.uploads.set(attachmentId,{c,bytes:held});await latency();return receipt(c,attachmentId);},
    status:async(c:any)=>{for(const [a,u] of place.uploads)if(u.c.clientUploadId===c.clientUploadId)return receipt(c,a);throw Error('Unknown');},
    commit:async(_kind:string,c:any)=>{
     const u=place.uploads.get(c.attachmentId),messageId=id(++serial),sequence=place.items.at(-1).sequence+1,size=imageHeaderBounds(u.bytes,u.c.mime)!;
     place.stored.set(messageId,{bytes:u.bytes,descriptor:{companyId:place.companyId,conversationId:place.conversationId,messageId,attachmentId:c.attachmentId,sha256:u.c.sha256,byteLength:u.bytes.length,mime:u.c.mime,...size,mode:u.c.mode}});
     probe.expect('recent-message-'+sequence,intended);place.items.push(row(place,messageId,sequence,true));await latency();
     return{state:'accepted' as const,receipt:{id:messageId,sequence,acceptedAt:Date.parse(place.items.at(-1).accepted_at)}};
    }}};
 }};
 const directory={snapshot:()=>members,subscribe,retireConversation(){members={...members,context:null};emit();return true;},leaveConversation(){members={...members,context:null};emit();return true;},reload:async()=>true,updateConversationUnread:()=>false};
 const bridge=createMembershipRecentBridge({cache,imageHistory:'placeholder-only',messageRemoval:true,conversationAccess:{now:Date.now,intervalMs:10000,timeoutMs:5000},
  auth:{snapshot:()=>auth,currentLease:()=>lease,subscribe,selectCompany:async(companyId:string)=>{auth={...auth,companyId};emit();return true;},signOut:async()=>{}} as never,
  members:directory as never,gate:{matches:()=>true,subscribe:()=>()=>{}},createId,schedule,timeoutMs:15000});
 const images=createNormalConversationImages({cache,recent:bridge,foreground:()=>foreground&&focused,createPort:current=>createPort(current,()=>queue.shift()??null),createResource,createThumbnail,digest,createId,schedule,now:Date.now,timeoutMs:15000});
 // As in the app: the picker keeps its conversation, whose access check waits until the return.
 let covered=false,shown=true;
 const visibility=()=>{
  const visible=foreground&&focused;
  if(!visible&&images.reviews.pickerGuard.retainDomain()===true)covered=bridge.pauseForegroundAccess()||covered;
  images.foregroundChanged();
  // The app takes the private screen down while covered and mounts it again after the check.
  if(!visible){shown=false;emit();return;}
  if(!covered){shown=true;emit();return;}
  covered=false;void bridge.resumeForegroundAccess(new AbortController().signal).then(resumed=>{if(!resumed)log('RESUME_REFUSED',{});shown=foreground&&focused;emit();});
 };
 AppState.addEventListener('change',s=>{foreground=s==='active';visibility();});
 if(Platform.OS==='android'){AppState.addEventListener('blur',()=>{focused=false;visibility();});AppState.addEventListener('focus',()=>{focused=true;visibility();});}
 async function open(p:number){members={...members,context:{companyId:places[p].companyId,companyName:places[p].name,conversationId:places[p].conversationId,kind:'patient'}};emit();await until(()=>bridge.snapshot().route==='chat','chat '+p);}
 return{places,bridge,subscribe,shown:()=>shown,images,queue,open,intend(c:readonly number[]){intended=c;},state:()=>({shown,foreground,focused,app:AppState.currentState,route:bridge.snapshot().route,queue:queue.length}),flicker(on:boolean){foreground=on;visibility();}};
}
function row(p:Place,messageId:string,sequence:number,own:boolean){return{id:messageId,company_id:p.companyId,conversation_id:p.conversationId,sender_id:own?user:id(7),sender_role:own?'patient':'staff',sequence,accepted_at:new Date(Date.UTC(2026,10,1)+sequence*60000).toISOString().replace('Z','000Z'),kind:'image',body:null,important:false,removed_scope:null};}
// Scroll decisions of the real screen since the last mark, printed when a reader is moved.
let trace:string[]=[];
const mark=(name:string)=>{trace.push(Date.now()%1000000+' == '+name);};
const view={offset:0};
const observe=(e:RecentScrollObservation)=>{
 if(e.event==='scroll'&&e.offset!==undefined)view.offset=e.offset;
 trace.push(Date.now()%1000000+' '+Object.entries(e).map(([k,v])=>typeof v==='number'?k+'='+Math.round(v):k==='event'?v:k+'='+v).join(' '));if(trace.length>600)trace.shift();};
async function until(check:()=>boolean|Promise<boolean>,what:string,ms=20000){const end=Date.now()+ms;while(!await check()){if(Date.now()>end)throw Error('Timed out: '+what);await wait(60);}}
type Lab=Awaited<ReturnType<typeof build>>;
const near=(a:readonly number[],b:readonly number[])=>a.every((v,i)=>Math.abs(v-b[i])<=14);
const at=async(where:string)=>(await probe.scan()).filter(s=>s.where===where);

// Deliberately expect the wrong photo once: a checker that stays silent proves nothing.
async function selfTest(lab:Lab){
 let detected=false;
 // The first rows can leave the screen while the conversation opens, so try the current last one.
 await until(async()=>{
  const rows=(await probe.scan()).filter(s=>s.where.startsWith('recent-message-'));if(!rows.length)return false;
  const where=rows[rows.length-1].where,right=expectedOf(lab,where),other=photos.find(p=>!near(p.colour,right))!.colour;
  probe.expect(where,other);await wait(1500);detected=(await probe.stats()).wrong.length>0;
  probe.expect(where,right);await wait(100);probe.reset();return detected;
 },'planted fault',60000);
 log('SELFTEST',{detected});
}
async function browse(lab:Lab){
 let place=0,opened=0,wrongOpened=0;
 for(let n=0;n<ROUNDS;n++){
  const r=Math.random();
  // A slow photo may open after its own check gave up; never browse under it.
  if((await at('image-preview-viewport')).length){await probe.tapLabel('Fechar imagem ampliada');await wait(300);}
  if(r<.6)await probe.fling((Math.random()<.55?-1:1)*(800+Math.random()*9000));
  else if(r<.68)void lab.bridge.snapshot().host?.refreshLatest();
  else if(r<.76){await lab.bridge.back();place=1-place;await lab.open(place);}
  else if(r<.8){lab.flicker(false);await wait(80);lab.flicker(true);}
  else{
   await wait(700);const rows=(await probe.scan()).filter(s=>s.where.startsWith('recent-message-'));
   const target=rows[Math.floor(Math.random()*rows.length)];if(!target||!await probe.tapRow(target.where))continue;
   let viewer:readonly {colour:readonly number[]}[]=[];
   await until(async()=>(viewer=await at('image-preview-viewport')).length>0,'viewer',8000).catch(()=>{});
   if(viewer.length){opened++;const expected=expectedOf(lab,target.where);if(!near(viewer[0].colour,expected)){wrongOpened++;log('WRONG_VIEWER',{row:target.where,expected,seen:viewer[0].colour});}
    await probe.tapLabel('Fechar imagem ampliada');await until(async()=>!(await at('image-preview-viewport')).length,'viewer closed');}
  }
  await wait(Math.random()<.3?600:Math.random()*160);
 }
 log('BROWSE',{...await probe.stats(),opened,wrongOpened,metrics:lab.images.metrics()});
}
function expectedOf(lab:Lab,where:string){const sequence=Number(where.split('-').pop()),p=sequence>5000?1:0,k=sequence-p*5000-1;if(k<PER_PLACE)return photos[p*PER_PLACE+k].colour;return sent.get(where)!;}
const sent=new Map<string,readonly number[]>();
// A tap can land on a button that is still being laid out, so repeat it until the photo is taken.
async function attach(lab?:Lab){
 for(let n=0;n<6;n++){
  await until(async()=>await probe.tapLabel('Anexar imagem')||await probe.tapLabel('Galeria')||(await probe.tapLabel('Anexar'),await wait(400),false),'attach');
  if(!lab)return;await wait(1200);if(!lab.queue.length)return;log('RETAP',{n});
 }
 throw Error('Attach ignored');
}
async function deliver(lab:Lab,p:number,colour:readonly number[],name:string,reading=false){
 // The composer needs the finished preview, not the picker frame.
 let shown:readonly {colour:readonly number[]}[]=[];
 const slow=setTimeout(()=>{void probe.describe().then(images=>log('SLOW_COMPOSER',{name,state:lab.state(),images}));},8000);
 await until(async()=>(shown=await at('image-composer-active')).length>0,'composer preview',60000).finally(()=>clearTimeout(slow));await wait(250);shown=await at('image-composer-active');
 const composer=shown.length>0&&near(shown[0].colour,colour);if(!composer)log('WRONG_COMPOSER',{name,expected:colour,seen:shown});
 mark('send tap');lab.intend(colour);const before=lab.places[p].items.length;
 // Small photos ask for the original first; that is the app's normal path.
 await until(async()=>{if(lab.places[p].items.length>before)return true;if(!await probe.tapLabel('Usar arquivo original'))await probe.tapLabel('Enviar imagem');await wait(300);return false;},'accepted',30000);
 const where='recent-message-'+lab.places[p].items.at(-1).sequence;sent.set(where,colour);
 let bubble:readonly {colour:readonly number[]}[]=[];
 if(reading){// Someone reading old messages stays there; they then go down on their own.
  const before=await probe.rowOnScreen('recent-message-'+(Number(where.split('-').pop())-1));mark('sent');await wait(3000);const pulled=await probe.rowOnScreen(where);log(pulled?'PULLED':'STAYED',{name,where,before});
  if(pulled)for(let k=0;k<trace.length;k+=25)log('TRACE',trace.slice(k,k+25));
  await until(async()=>{await probe.fling(9000);await wait(600);return probe.rowOnScreen(where);},'own way down',20000);
 }
 const started=Date.now();let nudged=0,onScreen=false;
 // Nothing scrolls here: a scroll now would tell the app to keep the reader's place.
 // A bubble still empty after 6 s is reported, with whether its row is on screen, then nudged.
 await until(async()=>{bubble=await at(where);if(!bubble.length&&Date.now()-started>6000+nudged*1500){if(!nudged){onScreen=await probe.rowOnScreen(where);if(!onScreen&&!reading)for(let k=0;k<trace.length;k+=25)log('TRACE',trace.slice(k,k+25));}await probe.fling(nudged++%2?6000:-900);}return bubble.length>0;},'bubble '+where,40000);
 // Photos above that load on the way down may still push the end away from this reader.
 if(nudged&&!reading)log('LATE_BUBBLE',{name,where,onScreen,ms:Date.now()-started,nudged});
 const ok=near(bubble[0].colour,colour);if(!ok)log('WRONG_BUBBLE',{name,where,expected:colour,seen:bubble[0].colour});
 await until(async()=>!(await at('image-composer-active')).length,'composer closed');return composer&&ok;
}
async function send(lab:Lab){
 let good=0,replaced=0;
 for(let n=0;n<SENDS;n++){
  const p=n%2;if(lab.bridge.snapshot().route==='chat')await lab.bridge.back();await lab.open(p);await wait(500);
  if(n%4===1){// Choose one, discard it, then choose another.
   const other=photos[(n*7+5)%photos.length];lab.queue.push({name:'descartada.png',bytes:decode(other.base64)});await attach(lab);
   await until(async()=>(await at('image-composer-active')).length>0,'discarded preview');await until(()=>probe.tapLabel('Cancelar imagem'),'discard');await until(async()=>!(await at('image-composer-active')).length,'discarded');replaced++;}
  // Half of the sends start after the reader scrolled to the end, and some while reading old messages.
  const reading=n%4===0,last='recent-message-'+lab.places[p].items.at(-1).sequence;
  trace=[];mark('open');
  let from=0;if(reading)await until(async()=>{mark('fling up');from=Math.max(from,view.offset);await probe.fling(-9000);await wait(1500);
   // Photos that load also push the last row away; only a real move up makes a reader.
   return from-view.offset>300&&!await probe.rowOnScreen(last);},'old messages');else if(n%4>1){await probe.fling(9000);await wait(1500);}
  const photo=photos[(2*PER_PLACE+n)%photos.length];lab.queue.push({name:'foto-'+n+'.png',bytes:decode(photo.base64)});await attach(lab);
  if(await deliver(lab,p,photo.colour,'foto-'+n,reading))good++;
 }
 log('SEND',{attempts:SENDS,good,replaced,...await probe.stats()});
}
async function pick(lab:Lab){
 let good=0;
 for(let n=0;n<PICKS;n++){
  const index=(n*11+3)%photos.length,name='foto-'+String(index).padStart(2,'0')+'.png',p=lab.bridge.snapshot().heading?.title===lab.places[0].name?0:1;
  await wait(800);log('PICK',{n,name});await attach();
  if(await deliver(lab,p,photos[index].colour,name))good++;
 }
 log('PICKED',{attempts:PICKS,good,...await probe.stats()});
}
function Screen({lab}:{lab:Lab}){
 const recent=useSyncExternalStore(lab.bridge.subscribe,lab.bridge.snapshot,lab.bridge.snapshot);
 const shown=useSyncExternalStore(lab.subscribe,lab.shown,lab.shown);
 if(!shown||recent.route!=='chat'||!recent.host)return <View/>;const host=recent.host;
 return <RecentConversationView observeScroll={observe} host={host} imageMessageFactory={lab.images.readerFor(host)} messageRemoval={lab.bridge.messageRemovalFor(host)} connected currentUserId={user}
  title={recent.heading?.title} subtitle={recent.heading?.subtitle} identityKind={recent.heading?.identityKind} onBack={()=>{}} onLogout={()=>{}}
  renderComposer={controls=><NormalImageComposer images={lab.images} host={host} controls={controls}/>}/>;
}
export default function App(){
 const [lab,setLab]=React.useState<Lab|null>(null);
 React.useEffect(()=>{void(async()=>{
  let stage='build';
  try{const ready=await build();setLab(ready);await ready.open(0);await wait(1500);log('START',{photos:photos.length});
   stage='selftest';await selfTest(ready);
   // One failed part must not hide the others.
   for(const [name,run] of [['browse',browse],['send',send],['pick',pick]] as const)
    try{await run(ready);}catch(e){log('PART_FAILED',{name,error:String(e),state:ready.state(),images:await probe.describe()});await wait(2500);await probe.tapLabel('Cancelar imagem');await ready.bridge.back();await ready.open(0);}
   log('DONE',{ok:true});
  }catch(e){log('FAILED',{stage,error:String(e),scan:await probe.scan().catch(()=>[])});}
 })();},[]);
 return <SafeAreaProvider><MediaWindowHost><View style={{flex:1}}>{lab?<Screen lab={lab}/>:<Text>Preparando</Text>}</View></MediaWindowHost></SafeAreaProvider>;
}
