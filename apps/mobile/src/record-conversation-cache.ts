import{packReceivedImage,unpackReceivedImage}from'./received-image-cache.ts';
import type{ImageDescriptor}from'../../../packages/chat-client/src/image-contract.ts';
import type{CacheScope,PrivateCacheStore}from'./conversation-cache.ts';
import type{RecentHistoryPage}from'../../../packages/chat-client/src/recent-history-read.ts';
import type{AudioTransferRead}from'../../../packages/chat-client/src/audio-transfer.ts';
import{CACHE_DEFAULT_MB,CACHE_RECORD_MAX,validRecordState,cacheUser,type CacheRecordState,type CacheRecordChange}from'./cache-record-store.ts';
const imagePrefix=(s:CacheScope)=>'i/'+s.companyId+'/'+s.conversationId+'/',imageKey=(s:CacheScope,id:string)=>{if(![s.companyId,s.conversationId,id].every(cacheUser))throw Error('Cache unavailable');return imagePrefix(s)+id;};
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const pageKey=(s:CacheScope)=>'p/'+s.companyId+'/'+s.conversationId,clipPrefix=(s:CacheScope)=>'a/'+s.companyId+'/'+s.conversationId+'/';
const clipKey=(s:CacheScope,c:AudioTransferRead)=>{if(s.companyId!==c.companyId||s.conversationId!==c.conversationId||!cacheUser(c.attachmentId)||!/^[a-f0-9]{64}$/.test(c.sha256)||!Number.isSafeInteger(c.byteLength)||c.byteLength<1||c.byteLength>1048576)throw Error('Cache unavailable');return clipPrefix(s)+c.attachmentId+'/'+c.sha256+'/'+c.byteLength;};
export function createRecordConversationCache(store:PrivateCacheStore,now:()=>number){
 const records=store.records!;let user:string|null=null,state:CacheRecordState|null=null,version=0,writeVersion=0,ready=false,failed=false,queue=Promise.resolve(),hydrating=Promise.resolve();const listeners=new Set<()=>void>();
 let view:Readonly<{bytes:number;messageBytes:number;audioBytes:number;imageBytes:number;images:number;conversations:number;audios:number;automatic:boolean;ready:boolean;failed:boolean;revision:number;limitMb:number;limitBytes:number;availableBytes:number|null;segmented:boolean}>=Object.freeze({bytes:0,messageBytes:0,audioBytes:0,imageBytes:0,images:0,conversations:0,audios:0,automatic:false,ready:false,failed:false,revision:0,limitMb:CACHE_DEFAULT_MB,limitBytes:CACHE_DEFAULT_MB*1048576,availableBytes:null as number|null,segmented:true});
 function emit(){
  let messageBytes=0,audioBytes=0,imageBytes=0,conversations=0,audios=0,images=0;
  if(user&&state){
   for(const record of state.records){
    switch(record.kind){
     case 'page': conversations++; messageBytes+=record.bytes; break;
     case 'audio': audios++; audioBytes+=record.bytes; break;
     case 'image': images++; imageBytes+=record.bytes; break;
    }
   }
  }
  view=Object.freeze({bytes:messageBytes+audioBytes+imageBytes,messageBytes,audioBytes,imageBytes,
   images,conversations,audios,automatic:!!user&&!!state?.automatic,ready,failed,revision:view.revision+1,
   limitMb:state?.limitMb??CACHE_DEFAULT_MB,limitBytes:state?.limitBytes??CACHE_DEFAULT_MB*1048576,
   availableBytes:state?.availableBytes??null,segmented:true});
  for(const listener of [...listeners])try{listener();}catch{}
 }
 function accept(next:CacheRecordState,external=false){if(!validRecordState(next))throw Error('Cache unavailable');if(external&&state&&next.generation!==state.generation){version++;writeVersion++;}state=next;}
 const current=(s:CacheScope)=>ready&&user===s.userId&&[s.userId,s.companyId,s.conversationId].every(cacheUser);
 async function refresh(){if(!user)return;const u=user;let next=await records.open(u);if(user!==u)return;if(next.records.reduce((n,x)=>n+x.bytes,0)>next.limitBytes)next=await records.apply(u,next.generation,{});if(user===u){accept(next,true);failed=false;emit();}}
 // Resolve generation only after the previous own commit. External refresh/clear
 // still fences by writeVersion and the store's atomic generation comparison.
 function enqueue(change:CacheRecordChange,retainDeletion=false){const u=user,gen=state?.generation,w=writeVersion;if(!u||!gen)return Promise.reject(Error('Cache unavailable'));const job=queue.then(async()=>{try{if(w!==writeVersion&&(!retainDeletion||user!==u))return;const currentGeneration=user===u?state?.generation:gen;if(!currentGeneration)throw Error('Cache unavailable');const next=await records.apply(u,currentGeneration,change);if(user===u){accept(next);failed=false;emit();}}catch{if(user===u){failed=true;emit();}throw Error('Cache unavailable');}finally{change.put?.bytes.fill(0);}});queue=job.catch(()=>{});return job;}
 async function migrate(u:string){if(state?.migrated)return;let raw:string|null=null;try{raw=await store.read();if(!raw){accept(await records.apply(u,state!.generation,{migrated:true}));return;}const old=JSON.parse(raw);if(old?.v!==1||old.user!==u){accept(await records.apply(u,state!.generation,{migrated:true}));return;}
  for(const p of old.pages??[]){if(user!==u)return;const parts=typeof p.key==='string'?p.key.split('/'):[];if(parts.length!==3||parts[0]!==u||!parts.every(cacheUser)||!Array.isArray(p.page?.items))continue;const bytes=encoder.encode(JSON.stringify(p.page));try{accept(await records.apply(u,state!.generation,{put:{key:'p/'+parts[1]+'/'+parts[2],kind:'page',bytes}}));}finally{bytes.fill(0);}}
  for(const c of old.clips??[]){if(user!==u)return;if(typeof c.key!=='string'||!c.key.startsWith(u+'/')||typeof c.hex!=='string'||!c.hex.length||c.hex.length>2097152||!/^(?:[a-f0-9]{2})+$/.test(c.hex))continue;const bytes=new Uint8Array(c.hex.length/2);for(let i=0;i<bytes.length;i++)bytes[i]=parseInt(c.hex.slice(i*2,i*2+2),16);try{accept(await records.apply(u,state!.generation,{put:{key:'a/'+c.key.slice(u.length+1),kind:'audio',bytes}}));}finally{bytes.fill(0);}}
  accept(await records.apply(u,state!.generation,{migrated:true,automatic:old.automatic===true}));await store.write(null);
 }finally{raw=null;}}
 async function bind(u:string){if(!cacheUser(u))throw Error('Cache unavailable');if(user===u){await hydrating;await refresh();return;}version++;writeVersion++;const epoch=version;user=u;ready=false;state=null;emit();hydrating=(async()=>{await queue;try{const s=await records.open(u);if(user!==u||version!==epoch)return;accept(s);await migrate(u);if(user===u&&version===epoch)failed=false;}catch{if(user===u)failed=true;}finally{if(user===u&&version===epoch){ready=true;emit();}}})();await hydrating;}
 return Object.freeze({bind,snapshot:()=>view,subscribe:(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};},ticket:()=>version,flush:()=>queue,
  async page(s:CacheScope){await hydrating;if(!current(s))return null;try{await refresh();if(!current(s)||!state)return null;const u=user!,gen=state.generation,bytes=await records.get(u,gen,pageKey(s));if(!bytes)return null;try{if(!current(s)||state.generation!==gen)return null;const page=JSON.parse(decoder.decode(bytes));if(!Array.isArray(page.items)||page.items.length>10000||typeof page.hasOlder!=='boolean')throw Error();return page as RecentHistoryPage;}finally{bytes.fill(0);}}catch{failed=true;emit();return null;}},
  putPage(s:CacheScope,page:RecentHistoryPage,ticket:number,removed?:boolean){if(ticket!==version||!current(s)||page.items.length>10000)return;const bytes=encoder.encode(JSON.stringify(page));if(bytes.length>CACHE_RECORD_MAX){bytes.fill(0);return;}void enqueue({...(removed?{removePrefix:clipPrefix(s)}:{}),put:{key:pageKey(s),kind:'page',bytes}}).then(()=>removed?enqueue({removePrefix:imagePrefix(s)}):undefined).catch(()=>{});},
  async audio(s:CacheScope,c:AudioTransferRead){await hydrating;if(!current(s))return null;try{await refresh();if(!current(s)||!state)return null;const b=await records.get(user!,state.generation,clipKey(s,c));if(b&&(!current(s)||b.length!==c.byteLength)){b.fill(0);return null;}return b;}catch{failed=true;emit();return null;}},
  async hasImage(s:CacheScope,messageId:string){
   await hydrating;
   await queue;
   if(!current(s))return false;
   try{
    await refresh();
    if(!current(s)||!state)return false;
    const key=imageKey(s,messageId);
    return state.records.some(record=>record.kind==='image'&&record.key===key);
   }catch{return false;}
  },
  async image(s:CacheScope,messageId:string){await hydrating;await queue;if(!current(s))return null;try{await refresh();if(!current(s)||!state)return null;const generation=state.generation,b=await records.get(user!,generation,imageKey(s,messageId));if(!b)return null;try{if(!current(s)||state?.generation!==generation)return null;return unpackReceivedImage({companyId:s.companyId,conversationId:s.conversationId,messageId},b);}finally{b.fill(0);}}catch{failed=true;emit();return null;}},
  putImage(s:CacheScope,descriptor:ImageDescriptor,b:Uint8Array,ticket:number){if(ticket!==version||!current(s)||descriptor.companyId!==s.companyId||descriptor.conversationId!==s.conversationId)return;try{const bytes=packReceivedImage(descriptor,b);void enqueue({put:{key:imageKey(s,descriptor.messageId),kind:'image',bytes}}).catch(()=>{});}catch{}},
  purgeImage(s:CacheScope,messageId:string){if(!current(s))return;version++;writeVersion++;void enqueue({removePrefix:imageKey(s,messageId)},true).catch(()=>{});},
  putAudio(s:CacheScope,c:AudioTransferRead,b:Uint8Array,ticket:number){if(ticket!==version||!current(s)||b.length!==c.byteLength)return;void enqueue({put:{key:clipKey(s,c),kind:'audio',bytes:Uint8Array.from(b)}}).catch(()=>{});},
  drop(s:CacheScope){if(!current(s))return;version++;writeVersion++;void enqueue({removePrefix:pageKey(s)}).then(()=>enqueue({removePrefix:clipPrefix(s)})).then(()=>enqueue({removePrefix:imagePrefix(s)})).catch(()=>{});},
  async purgeAudio(s:CacheScope){await hydrating;if(!current(s))throw Error('Cache unavailable');version++;writeVersion++;await enqueue({removePrefix:clipPrefix(s)});},
  async setAutomatic(v:boolean){if(!ready||!user)return false;try{await enqueue({automatic:v});return true;}catch{return false;}},
  async setLimitMb(v:number){if(!ready||!user)return false;try{await enqueue({limitMb:v});return true;}catch{return false;}},
  async clear(){if(!user)return false;version++;writeVersion++;try{await enqueue({clear:true});return true;}catch{return false;}},
  retire(){version++;user=null;state=null;ready=false;listeners.clear();emit();},
  async logout(){const u=user,gen=state?.generation;version++;writeVersion++;user=null;state=null;ready=false;failed=false;emit();if(!u||!gen)return true;try{const task=queue.then(()=>records.apply(u,gen,{logout:true}));queue=task.then(()=>{},()=>{});await task;await store.write(null);return true;}catch{return false;}},
 });
}
