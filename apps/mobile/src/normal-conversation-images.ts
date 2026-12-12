import {patientCompany,readCompanyImagePage} from './company-image-page.ts';
import type {CompanyGallery} from './CompanyGallery.tsx';
import type {OwnMembership} from '../../../packages/chat-client/src/membership-directory.ts';
import type {MemberContext} from './membership-host.ts';
import {createReceivedThumbnailMemory} from './received-thumbnail-memory.ts';
import type{ConversationCache}from'./conversation-cache.ts';
import{createImageOperationLane}from'./image-operation-lane.ts';
import type{ImageMessageFactory}from'./PrivateImageMessage.tsx';
import{createScopedImageReviewHost,imageReviewBlocksNavigation}from'./scoped-image-review-host.ts';
import{createScopedReviewedImage}from'./scoped-reviewed-image.ts';
import{createConversationImageRead,sameImageDescriptor,type ImageResource}from'./conversation-image-read.ts';
import type{ImageDescriptor}from'../../../packages/chat-client/src/image-contract.ts';
import type{createMembershipRecentBridge}from'./membership-recent-bridge.ts';
import type{createRecentConversationHost}from'./recent-conversation-host.ts';
import type{ImageReviewPort,createImageReview}from'./image-review.ts';
type Recent=ReturnType<typeof createMembershipRecentBridge>;type Host=ReturnType<typeof createRecentConversationHost>;
/** Root-owned normal presentation composition. No token lookup, Auth login,
 * server grant, inspection proof or publication decision lives in this owner. */
export function createNormalConversationImages(d:Readonly<{cache?:ConversationCache;createThumbnail?:(preview:import('./local-image.ts').LocalImagePreview)=>Promise<string|null>;hasDecodedThumbnail?:(uri:string)=>Promise<boolean>;recent:Recent;foreground:()=>boolean;createPort:(current:()=>boolean)=>ImageReviewPort;createResource:(bytes:Uint8Array,descriptor:ImageDescriptor)=>Promise<ImageResource>;digest:(bytes:Uint8Array)=>Promise<string>;createId:()=>string;schedule:(f:()=>void,ms:number)=>()=>void;now:()=>number;timeoutMs:number}>){
 const stats={downloads:0,cacheHits:0,readMs:0,cacheMs:0,cacheReadMs:0,cacheVerifyMs:0,cacheWriteMs:0,authorizeMs:0,decodeMs:0,prepareMs:0,hashMs:0,uploadMs:0,statusMs:0,confirmMs:0};const reviews=createScopedImageReviewHost({...d,createPort:current=>{const port=d.createPort(current);return{...port,prepare:async(source,mode)=>{const start=d.now();try{return await port.prepare(source,mode);}finally{stats.prepareMs+=d.now()-start;}}};}});let closed=false,cleanupFailed=false;const entries=new Set<Entry>();
 type Entry={host:Host;scope:NonNullable<ReturnType<Recent['captureImageScope']>>;senders:Set<ReturnType<typeof createScopedReviewedImage>>;readers:Set<ReturnType<typeof createConversationImageRead>>;parked:Map<string,{reader:ReturnType<typeof createConversationImageRead>;ticket:number}>;invalidate:(id?:string)=>void;retired:boolean;sender:(review:ReturnType<typeof createImageReview>)=>ReturnType<typeof createScopedReviewedImage>;reader:ImageMessageFactory;gallery?:CompanyGallery;lane:ReturnType<typeof createImageOperationLane>};
 const thumbnails=createReceivedThumbnailMemory();
 const foreground=()=>{try{return !closed&&d.foreground()===true;}catch{return false;}};
 const live=(e:Entry)=>!e.retired&&foreground()&&e.scope.current();
 function retire(e:Entry){if(e.retired)return;e.retired=true;entries.delete(e);e.lane.close();for(const s of e.senders)s.close();for(const r of e.readers)r.close();e.senders.clear();e.readers.clear();e.parked.clear();}
 let session:string|undefined, sessionUserId:string|undefined;
 const sync=()=>{if(d.recent.snapshot?.().route==='signed-out')thumbnails.clear();for(const e of [...entries])if(!live(e))retire(e);};
 const stop=d.recent.subscribe(sync);
 const stopInvalidations=d.recent.onMediaInvalidated?.(({userId,companyId,conversationId},messageId)=>{
  if(sessionUserId===userId)thumbnails.forgetConversation(companyId,conversationId,messageId);
  for(const entry of entries){
   const c=entry.scope.context;
   if(c.userId===userId&&c.companyId===companyId&&c.conversationId===conversationId)entry.invalidate(messageId);
  }
 });
 function bind(host:Host){if(!foreground())return null;sync();const scope=d.recent.captureImageScope(host);if(!scope?.current())return null;
  const sessionId=JSON.stringify([scope.context.userId,scope.context.sessionKey]);
  if(session!==sessionId){thumbnails.clear();session=sessionId;sessionUserId=scope.context.userId;}
  for(const e of entries)if(e.host===host&&e.scope===scope)return e;
  const source=scope.conversation.imageTransfer!,lane=createImageOperationLane({current:()=>live(e),busy:()=>source.busy?.()??false,schedule:d.schedule,timeoutMs:d.timeoutMs});
  const e:Entry={host,scope,senders:new Set(),readers:new Set(),parked:new Map(),invalidate:()=>{},retired:false,sender:null!,reader:null!,lane};entries.add(e);
  const measured=async<T>(field:'uploadMs'|'statusMs'|'confirmMs',action:()=>Promise<T>)=>{const start=d.now();try{return await action();}finally{stats[field]+=d.now()-start;}};
  const read=(...args:Parameters<typeof source.read>)=>lane.run(args[1],async signal=>{
   const command=args[0],cacheScope={userId:scope.context.userId,companyId:command.companyId,conversationId:command.conversationId};
   const cache=d.cache,resolver=source.resolve,ticket=cache?.ticket();let result:Awaited<ReturnType<typeof source.read>>|null=null;
   let candidate=false,started=d.now();try{candidate=!!cache&&!!resolver&&await cache.hasImage(cacheScope,command.messageId);}catch{}stats.cacheMs+=d.now()-started;
   if(!live(e)||signal.aborted)throw Error('Image unavailable');let before:ImageDescriptor|null=null;
   if(candidate&&cache&&resolver){
    // Exact Edge opening guard (including operational OFF), then message/removal
    // descriptor. Never fall back to a network read after an authorization denial.
    started=d.now();before=await resolver(command,signal);stats.authorizeMs+=d.now()-started;started=d.now();
    try{const readAt=d.now();result=await cache.image(cacheScope,command.messageId);stats.cacheReadMs+=d.now()-readAt;const verifyAt=d.now();if(result&&(!sameImageDescriptor(before,result.descriptor)||await d.digest(result.bytes)!==before.sha256)){result.bytes.fill(0);result=null;}stats.cacheVerifyMs+=d.now()-verifyAt;}
    catch{result?.bytes.fill(0);result=null;}stats.cacheMs+=d.now()-started;
   }
   if(!live(e)||signal.aborted){result?.bytes.fill(0);throw Error('Image unavailable');}const hit=!!result;
   if(!result){
    started=d.now();
    try{args[2]?.(Object.freeze({loaded:0,total:null}));}catch{}
    result=await source.read(command,signal,args[2]);stats.readMs+=d.now()-started;stats.downloads++;
   }
   try{
    if(!live(e)||signal.aborted)throw Error('Image unavailable');
    // A cache miss already traverses the full Edge read/authorization path.
    if(hit&&before&&resolver){started=d.now();const after=await resolver(command,signal);stats.authorizeMs+=d.now()-started;if(!sameImageDescriptor(before,after)||!sameImageDescriptor(before,result.descriptor))throw Error('Image unavailable');}
    if(hit)stats.cacheHits++;
    if(!hit&&cache&&ticket!==undefined){try{const writeStart=d.now();cache.putImage(cacheScope,result.descriptor,result.bytes,ticket);void cache.flush().then(()=>{stats.cacheWriteMs+=d.now()-writeStart;}).catch(()=>{});}catch{}}
    return result;
   }catch{result.bytes.fill(0);throw Error('Image unavailable');}

  });
  const transfer={active:()=>live(e)&&source.active(),
   upload:(...args:Parameters<typeof source.upload>)=>lane.run(args[2],signal=>measured('uploadMs',()=>source.upload(args[0],args[1],signal)),true),
   status:(...args:Parameters<typeof source.status>)=>lane.run(args[1],signal=>measured('statusMs',()=>source.status(args[0],signal)),true),
   commit:(...args:Parameters<typeof source.commit>)=>lane.run(args[2],signal=>measured('confirmMs',()=>source.commit(args[0],args[1],signal)),true),read};

  e.sender=review=>{for(const prior of [...e.senders])if(['closed','sent'].includes(prior.snapshot().phase))e.senders.delete(prior);if(!live(e)||e.senders.size>=4)throw Error('Image unavailable');const controller=createScopedReviewedImage({enabled:true,context:scope.context,current:()=>live(e),review,transport:transfer,digest:async bytes=>{const start=d.now();try{return await d.digest(bytes);}finally{stats.hashMs+=d.now()-start;}},createId:d.createId,schedule:d.schedule,timeoutMs:d.timeoutMs,onSent:()=>{if(!live(e))return;review.discard();if(live(e))void host.refreshLatest().catch(()=>{});}});e.senders.add(controller);return controller;};
  const authorizedRow=(id:string)=>{
   if(!live(e))return undefined;
   const history=host.history.snapshot(),row=history.messages.find(m=>m.id===id);
   if(row?.removedScope)thumbnails.forget(thumbnailKey(id));
   return history.status==='ready'&&row?.kind==='image'&&!row.removedScope?row:undefined;
  };
  const visible=(id:string)=>authorizedRow(id)!==undefined;
  const thumbnailKey=(id:string)=>JSON.stringify([scope.context.sessionKey,scope.context.userId,scope.context.companyId,scope.context.conversationId,id]);
  const reusable=!!d.createThumbnail||!!d.hasDecodedThumbnail;
  const known=(id:string)=>reusable&&thumbnails.get(thumbnailKey(id))!==undefined;
  const messageOf=new WeakMap<ReturnType<typeof createConversationImageRead>,string>();
  const readerTicket=new WeakMap<ReturnType<typeof createConversationImageRead>,number>();
  const available=(id:string,held?:ReturnType<typeof createConversationImageRead>)=>visible(id)||
   (!!held&&messageOf.get(held)===id&&e.readers.has(held)&&held.snapshot().phase==='ready');
  e.invalidate=id=>{
   for(const r of [...e.readers])if(id===undefined||messageOf.get(r)===id)r.close();
  };
  // Recycle cells within this live, subscribed conversation only. A new host
  // must resolve the descriptor again through the existing restoration path.
  const warm=(id:string)=>{
   const item=e.parked.get(id);
   if(!item||!visible(id)||item.ticket!==d.cache?.ticket())return undefined;
   const view=item.reader.snapshot(),saved=thumbnails.get(thumbnailKey(id));
   return saved&&view.phase==='ready'&&view.preview===saved.preview?item.reader:undefined;
  };
  const park=(id:string,r:ReturnType<typeof createConversationImageRead>)=>{
   const saved=thumbnails.get(thumbnailKey(id)),ticket=d.cache?.ticket();
   if(!saved?.preview.uri.startsWith('data:image/png;base64,')||ticket===undefined||readerTicket.get(r)!==ticket||!visible(id)||messageOf.get(r)!==id||
      r.snapshot().preview!==saved.preview||!r.releaseOriginal()){r.close();return;}
   const previous=e.parked.get(id);
   if(previous&&previous.reader!==r)previous.reader.close();
   e.parked.delete(id);e.parked.set(id,{reader:r,ticket});
   while(e.parked.size>12)e.parked.values().next().value!.reader.close();
  };
  const openReader=(id:string,gallery?:{allowed:()=>boolean;subscribe:(fn:()=>void)=>()=>void})=>{
   const parked=gallery?undefined:warm(id);if(parked){e.parked.delete(id);return parked;}
   if(!gallery)e.parked.get(id)?.reader.close();
   for(const prior of [...e.readers])if(prior.snapshot().phase==='closed')e.readers.delete(prior);
   let lastAuthorized=authorizedRow(id);
   if(!(gallery?gallery.allowed():lastAuthorized)||e.readers.size>=100)throw Error('Image unavailable');
   const ticket=d.cache?.ticket();
   const readable=()=>{
    if(gallery)return gallery.allowed();
    const row=authorizedRow(id);
    if(row)lastAuthorized=row;
    return row!==undefined;
   };
   const retainReadyPreview=()=>{
    if(gallery||!live(e)||ticket!==d.cache?.ticket())return false;
    const page=host.history.snapshot();
    return page.status==='loading'&&page.busy&&page.mode==='latest'&&!page.cancelling&&
     !!lastAuthorized&&!lastAuthorized.removedScope&&page.messages.includes(lastAuthorized);
   };
   const key=thumbnailKey(id);
   const restore=async(signal:AbortSignal)=>{
    const saved=thumbnails.get(key),cache=d.cache;
    if(!saved||!cache||!source.resolve||!reusable)return null;
    const cacheScope={userId:scope.context.userId,companyId:scope.context.companyId,conversationId:scope.context.conversationId};
    const ticket=cache.ticket();
    const [stored,decoded]=await Promise.all([cache.hasImage(cacheScope,id),saved.preview.uri.startsWith('data:image/')||d.hasDecodedThumbnail?.(saved.preview.uri).catch(()=>false)||false]);
    if(!stored||!decoded){if(thumbnails.get(key)===saved)thumbnails.forget(key);return null;}
    if(!readable()||signal.aborted)return null;
    // The bitmap was verified when created. Reauthorize immediately before showing it.
    const descriptor=await lane.run(signal,s=>source.resolve!({companyId:cacheScope.companyId,conversationId:cacheScope.conversationId,messageId:id},s));
    if(!readable()||signal.aborted||ticket!==cache.ticket())throw Error('Image unavailable');
    if(!sameImageDescriptor(descriptor,saved.descriptor)){thumbnails.forget(key);return null;}
    return saved;
   };
   let controller:ReturnType<typeof createConversationImageRead>;controller=createConversationImageRead({command:{companyId:scope.context.companyId,conversationId:scope.context.conversationId,messageId:id},scope:{current:readable,retainReadyPreview,subscribe:gallery?.subscribe??(fn=>{const stops=[d.recent.subscribe(fn),host.history.subscribe(fn)];return()=>{for(const stop of stops)stop();};})},transport:transfer,restoreThumbnail:reusable?restore:undefined,
    forgetThumbnail:uri=>{if(thumbnails.get(key)?.preview.uri===uri)thumbnails.forget(key);},
    createThumbnail:d.cache&&source.resolve?d.createThumbnail:undefined,
    rememberThumbnail:reusable?(descriptor,preview)=>{
     if(preview.uri.startsWith('data:image/')||d.hasDecodedThumbnail)thumbnails.remember(key,{descriptor,preview});
    }:undefined,
    createResource:async(bytes,descriptor)=>{const started=d.now();try{return await d.createResource(bytes,descriptor);}finally{stats.decodeMs+=d.now()-started;}}});
   const original=controller;controller=Object.freeze({...original,close(){if(e.parked.get(id)?.reader===controller)e.parked.delete(id);e.readers.delete(controller);original.close();}});messageOf.set(controller,id);if(d.cache)readerTicket.set(controller,d.cache.ticket());e.readers.add(controller);return controller;
  };
  e.reader=Object.assign((id:string)=>openReader(id),{warm,park,known,available,
   dimensions:(id:string,held?:ReturnType<typeof createConversationImageRead>)=>available(id,held)?thumbnails.get(thumbnailKey(id))?.descriptor:undefined,
   subscribe:(fn:()=>void)=>{const stops=[d.recent.subscribe(fn),host.history.subscribe(fn)];return()=>{for(const stop of stops)stop();};}});
  const masks=d.recent.galleryRemovalsFor?.(host),readHistory=scope.conversation.readRecent;
  if(masks&&readHistory){
   const current=()=>live(e)&&source.active()&&host.snapshot().status==='active';
   const subscribe=(fn:()=>void)=>{
    const stops=[d.recent.subscribe(fn),host.history.subscribe(fn),masks.subscribe(fn)];
    return ()=>{for(const stop of stops)stop();};
   };
   // Only a verified history page can mint its reader. Never add old rows to
   // the chat viewport or let an arbitrary id open a file outside the page.
   e.gallery={current,subscribe,async page(before,signal){
    const page=await readCompanyImagePage(scope.context,current,readHistory,before,signal);
    const listed=new Set(page.images.map(row=>row.id));
    const allowed=(id:string)=>{
     if(signal.aborted||!current()||!listed.has(id)||masks.has(id))return false;
     const row=host.history.snapshot().messages.find(m=>m.id===id);
     return !row||row.kind==='image'&&!row.removedScope;
    };
    const observe=(fn:()=>void)=>{
     const stop=subscribe(fn);
     signal.addEventListener('abort',fn);
     return ()=>{stop();signal.removeEventListener('abort',fn);};
    };
    const reader=Object.assign((id:string)=>openReader(id,{allowed:()=>allowed(id),subscribe:observe}),
      {available:allowed,subscribe:observe});
    return {...page,reader,allowed,async thumbnail(id,abort){
     if(!allowed(id)||abort.aborted)return null;
     const cache=d.cache,resolve=source.resolve,key=thumbnailKey(id),saved=thumbnails.get(key);
     if(!saved||!cache||!resolve||!saved.preview.uri.startsWith('data:image/png;base64,'))return null;
     const {userId,companyId,conversationId}=scope.context,ticket=cache.ticket();
     if(!await cache.hasImage({userId,companyId,conversationId},id)||!allowed(id)||abort.aborted)return null;
     const verified=await lane.run(abort,s=>resolve({companyId,conversationId,messageId:id},s));
     return allowed(id)&&!abort.aborted&&ticket===cache.ticket()&&saved===thumbnails.get(key)&&
       sameImageDescriptor(verified,saved.descriptor)?saved.preview.uri:null;
    }};
   }};
  }
  return e;
 }
 return Object.freeze({metrics:()=>Object.freeze({...stats}),reviews,senderFor:(host:Host)=>bind(host)?.sender,readerFor:(host:Host)=>bind(host)?.reader,
  companyFor(host:Host,members:readonly OwnMembership[],selected:MemberContext|null){
   if(selected?.kind!=='patient')return;
   const e=bind(host);
   if(!e?.gallery?.current())return;
   const company=patientCompany(members,selected,e.scope.context);
   if(company)return {company,gallery:e.gallery};
  },
  blocksNavigation(host:Host){const review=reviews.bind(host).snapshot().review;if(imageReviewBlocksNavigation(review))return true;for(const e of entries)if(e.host===host&&live(e)&&[...e.senders].some(s=>!['closed','sent','failed','rejected','cancelled'].includes(s.snapshot().phase)))return true;return false;},
  foregroundChanged(){reviews.foregroundChanged();sync();},
  dispose(){if(closed)return;closed=true;thumbnails.clear();stop();stopInvalidations?.();for(const e of [...entries])retire(e);try{reviews.dispose();}catch{cleanupFailed=true;}},cleanupPending:()=>cleanupFailed||reviews.cleanupPending(),retryFinalCleanup:()=>{try{const ok=reviews.retryFinalCleanup();if(ok)cleanupFailed=false;return ok;}catch{return false;}}
 });
}
export type NormalConversationImages=ReturnType<typeof createNormalConversationImages>;
