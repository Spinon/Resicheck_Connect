import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createNormalConversationImages} from '../src/normal-conversation-images.ts';
import {createConversationCache} from '../src/conversation-cache.ts';
import {planRecordChange,type CacheRecordChange,type CacheRecordState} from '../src/cache-record-store.ts';
import {createWebReceivedImage} from '../src/web-received-image.ts';

// Every photo carries its own company, conversation and message in its bytes, so
// a thumbnail shown under any other message is detected by content, not by id.
const id=(n:number)=>'2a700000-0000-4000-8000-'+String(n).padStart(12,'0');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const user=id(1),companies=[id(10),id(11)],conversations=[id(20),id(21),id(22)];
// Two companies, one of them with two conversations, reusing the same message ids.
const places=[[companies[0],conversations[0]],[companies[1],conversations[1]],[companies[1],conversations[2]]] as const;
const messageIds=Array.from({length:14},(_,n)=>id(100+n));
type Reader=ReturnType<NonNullable<ReturnType<ReturnType<typeof createNormalConversationImages>['readerFor']>>>;

function random(seed:number){return()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function recordStore(){
 const accounts=new Map<string,CacheRecordState>(),data=new Map<string,Uint8Array>();let revision=9000;
 return {read:async()=>null,write:async()=>{},records:{
  async open(u:string){if(!accounts.has(u))accounts.set(u,{generation:id(++revision),automatic:false,limitMb:100,limitBytes:100*1048576,availableBytes:null,migrated:true,records:[]});return structuredClone(accounts.get(u)!);},
  async get(u:string,generation:string,key:string){assert.equal(accounts.get(u)!.generation,generation);return data.get(u+'/'+key)?.slice()??null;},
  async apply(u:string,generation:string,change:CacheRecordChange){const prior=accounts.get(u)!;assert.equal(prior.generation,generation);const plan=planRecordChange(prior,change,Date.now(),null);for(const key of plan.removed)data.delete(u+'/'+key);if(change.put&&plan.state.records.some(r=>r.key===change.put!.key))data.set(u+'/'+change.put.key,change.put.bytes.slice());const next={...plan.state,generation:change.removePrefix||change.clear?id(++revision):prior.generation};accounts.set(u,next);return structuredClone(next);},
 }};
}

async function session(seed:number,steps:number){
 const next=random(seed),pick=<T>(all:readonly T[])=>all[Math.floor(next()*all.length)];
 const pause=()=>new Promise<void>(r=>{let turns=Math.floor(next()*6);const turn=()=>turns--<=0?r():setImmediate(turn);turn();});
 const label=(company:string,conversation:string,message:string)=>['photo',company,conversation,message].join('|');
 const photo=(company:string,conversation:string,message:string)=>new TextEncoder().encode(label(company,conversation,message));
 const listeners=new Set<()=>void>(),emit=()=>{for(const f of [...listeners])f();};
 const cache=createConversationCache(recordStore());await cache.bind(user);
 let foreground=true,at=0,shown=0,restored=0;
 const hosts=places.map(([companyId,conversationId],index)=>{
  const history=new Set<()=>void>();let status='ready',removed=new Set<string>();
  const messages=()=>messageIds.map(m=>({id:m,kind:'image',removedScope:removed.has(m)?'all':null}));let rows=messages();
  const page=()=>({status,busy:status==='loading',mode:'latest',cancelling:false,messages:rows});
  const host={snapshot:()=>({status:'active'}),history:{snapshot:page,subscribe:(f:()=>void)=>{history.add(f);return()=>history.delete(f);}}};
  const descriptor=(messageId:string)=>{const bytes=photo(companyId,conversationId,messageId);return{companyId,conversationId,messageId,attachmentId:id(1000+index*100+messageIds.indexOf(messageId)),sha256:sha(bytes),byteLength:bytes.length,mime:'image/png' as const,width:16,height:16,mode:'original' as const};};
  const active=()=>foreground&&at===index;
  const source={active,busy:()=>false,
   resolve:async(c:{messageId:string})=>{await pause();if(!active())throw Error('Image unavailable');return descriptor(c.messageId);},
   read:async(c:{messageId:string})=>{await pause();if(next()<.08)throw Error('Synthetic read failure');const bytes=photo(companyId,conversationId,c.messageId);await pause();return{descriptor:descriptor(c.messageId),bytes};}};
  let token={},scope:object|null=null;
  return{host,companyId,conversationId,
   leave(){scope=null;token={};},
   scope(){const mine=token;return scope??=Object.freeze({context:{userId:user,sessionKey:'synthetic',companyId,conversationId},current:()=>active()&&token===mine,conversation:{imageTransfer:source}});},
   refresh(value:string){status=value;rows=messages();for(const f of [...history])f();},
   remove(m:string){removed=new Set([...removed,m].slice(-3));rows=messages();for(const f of [...history])f();}};
 });
 const recent={snapshot:()=>({route:'chat',host:hosts[at].host}),captureMediaScope:()=>({token:hosts[at],current:()=>foreground}),
  captureImageScope:(host:unknown)=>host===hosts[at].host&&foreground?hosts[at].scope():null,subscribe:(f:()=>void)=>{listeners.add(f);return()=>listeners.delete(f);}};
 let serial=0;
 const owner=createNormalConversationImages({cache,recent:recent as never,foreground:()=>foreground,
  createPort:()=>({pick:async()=>null,prepare:async()=>{throw Error('Unused');},owns:()=>false,read:async()=>new Uint8Array(),release(){},dispose(){}}),
  createResource:async(bytes,d)=>{await pause();return createWebReceivedImage(bytes,d);},
  // Reads the pixels back from the resource, as the canvas and native codecs do.
  createThumbnail:async preview=>{const b=Buffer.from(await(await fetch(preview.uri)).arrayBuffer());await pause();return next()<.05?null:'data:image/png;base64,'+b.toString('base64');},
  digest:async b=>sha(b),createId:()=>id(5000+ ++serial),schedule:(f,ms)=>{const t=setTimeout(f,ms);return()=>clearTimeout(t);},now:Date.now,timeoutMs:2000});
 const content=async(uri:string)=>uri.startsWith('data:')?Buffer.from(uri.split(',')[1],'base64').toString():(await fetch(uri)).text();
 const held:{message:string;expected:string;reader:Reader;factory:NonNullable<ReturnType<typeof owner.readerFor>>;place:number}[]=[];
 async function inspect(){
  for(const h of held){
   const view=h.reader.snapshot();if(!view.preview)continue;
   assert.equal(h.place,at,'a photo stayed visible after leaving its conversation');
   if(view.preview.uri.startsWith('data:')){assert.equal(await content(view.preview.uri),h.expected);shown++;}
   else{const text=await content(view.preview.uri).catch(()=>null);if(text!==null)assert.equal(text,h.expected);}
  }
 }
 try{
  for(let n=0;n<steps;n++){
   const factory=owner.readerFor(hosts[at].host as never),roll=next();
   if(roll<.45&&factory){
    const message=pick(messageIds);let reader:Reader;
    try{const parked=factory.warm?.(message);reader=factory(message);if(parked)restored++;}catch{continue;}
    held.push({message,expected:label(hosts[at].companyId,hosts[at].conversationId,message),reader,factory,place:at});
    void reader.load();
   }else if(roll<.65&&held.length){const h=held.splice(Math.floor(next()*held.length),1)[0];if(next()<.8)h.factory.park!(h.message,h.reader);else h.reader.close();}
   else if(roll<.72&&held.length){const h=pick(held);void h.reader.viewerUri().then(async uri=>{if(uri){const text=await content(uri).catch(()=>null);if(text!==null)assert.equal(text,h.expected);}});}
   else if(roll<.76&&held.length)pick(held).reader.displayFailed();
   else if(roll<.82){hosts[at].refresh('loading');await pause();hosts[at].refresh('ready');}
   else if(roll<.86)hosts[at].remove(pick(messageIds));
   else if(roll<.88)cache.purgeImage({userId:user,companyId:hosts[at].companyId,conversationId:hosts[at].conversationId},pick(messageIds));
   else if(roll<.94){hosts[at].leave();at=Math.floor(next()*hosts.length);emit();}
   else if(roll<.96){foreground=false;owner.foregroundChanged();await pause();foreground=true;owner.foregroundChanged();}
   await pause();await inspect();
  }
  return{shown,restored};
 }finally{owner.dispose();}
}

test('each thumbnail and original always belongs to its own message, conversation and company',async()=>{
 let shown=0,restored=0;
 for(let seed=1;seed<=12;seed++){const r=await session(seed,250);shown+=r.shown;restored+=r.restored;}
 // The invariant only means something if photos were really shown and reused.
 assert(shown>1000,'too few thumbnails inspected: '+shown);assert(restored>=5,'too few reused thumbnails: '+restored);
});
