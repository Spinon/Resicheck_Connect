import type{HistoryMessage}from'../../../packages/chat-client/src/text-history.ts';
export const RECENT_END_DISTANCE=96;
export function nearRecentEnd(m:Readonly<{offset:number;height:number;contentHeight:number}>){return[m.offset,m.height,m.contentHeight].every(Number.isFinite)&&m.height>0&&m.contentHeight>0&&Math.max(0,m.contentHeight-m.height-m.offset)<=RECENT_END_DISTANCE;}
/** Whether the reader is still at the end. A composer that opens or a photo that
 * grows moves the end away without the reader moving, so only going up from the
 * last end counts as leaving. Older pages added above never restore it. */
export function createEndReader(){
 let owner:object|null=null,end:number|null=null;
 return Object.freeze({observe(next:object,m:Readonly<{offset:number;height:number;contentHeight:number}>){
  if(owner!==next){owner=next;end=null;}
  if(nearRecentEnd(m))end=Math.max(0,m.contentHeight-m.height);
  else if(end!==null&&!(m.offset>=end-RECENT_END_DISTANCE))end=null;
  return end!==null;
 }});
}
/** Arrival classification precedes geometry updates. Receipts/edits/pagination
 * are not arrivals, and manual intent is never inferred from sender identity. */
export function createRecentArrivalIntent(){
 let owner:object|null=null,initialized=false,maximum=0,pending:string|null=null,presented=new Set<string>();
 return Object.freeze({observe(input:Readonly<{owner:object;ready:boolean;older:boolean;messages:readonly Pick<HistoryMessage,'id'|'sequence'>[];pendingId:string|null;presentedKeys?:readonly string[];nearEnd:boolean;moving:boolean}>):'entry'|'own-send'|'arrival'|null{
  if(owner!==input.owner){owner=input.owner;initialized=false;maximum=0;pending=null;presented=new Set();}
  const own=input.pendingId!==null&&input.pendingId!==pending;pending=input.pendingId;
  // Sending inserts a bubble just like receiving one. Keep a reader's
  // position, including while the acknowledgement or a refresh is pending.
  const followOwn = own && !input.older && !input.moving
    && (input.nearEnd || (maximum === 0 && input.messages.length === 0));
  if(!input.ready)return followOwn?'own-send':null;
  const max=input.messages.at(-1)?.sequence??0,entry=!initialized,arrived=initialized&&!input.older&&input.messages.some(message=>message.sequence>maximum&&!presented.has(message.id));initialized=true;maximum=Math.max(maximum,max);presented=new Set(input.presentedKeys??input.messages.map(message=>message.id));
  if (own) return followOwn ? 'own-send' : null;
  if (input.older || input.moving) return null;
  return entry?'entry':arrived&&input.nearEnd?'arrival':null;
 }});
}
