import type{ConversationTimelineRow}from'./conversation-timeline.ts';
/** Rows near the end that may be on screen even when the list has not said so. */
export const END_IMAGE_ROWS=8;
/** Images on screen. FlatList stops at the first row whose stored position is
 * stale, which happens when a photo above changes height. Rows are contiguous,
 * so gaps are filled, and near the end of the conversation the last rows count. */
export function visibleConversationImages(rows:readonly ConversationTimelineRow[],viewable:ReadonlySet<string>,nearEnd:boolean):ReadonlySet<string>{
 let first=-1,last=-1;
 rows.forEach((row,index)=>{if(viewable.has(row.key)){if(first<0)first=index;last=index;}});
 const ids=new Set<string>(),end=nearEnd?Math.max(last+1,rows.length-END_IMAGE_ROWS):rows.length;
 rows.forEach((row,index)=>{if(row.message?.kind==='image'&&(first>=0&&index>=first&&index<=last||index>=end))ids.add(row.message.id);});
 return ids;
}
/** The end is on screen or less than one screen below, so a late layout still counts. */
export function endWithinOneScreen(m:Readonly<{offset:number;height:number;contentHeight:number}>){
 return[m.offset,m.height,m.contentHeight].every(Number.isFinite)&&m.height>0&&m.contentHeight>0&&m.contentHeight-m.height-m.offset<=m.height;
}
