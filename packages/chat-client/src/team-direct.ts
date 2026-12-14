export type TeamAction = 'people'|'read'|'send'|'authors';
export type TeamQuery = Readonly<{
  action:TeamAction; company:string; peer?:string; cursor?:string;
  client?:string; body?:string; conversation?:string; ids?:string;
}>;
export type Person = Readonly<{id:string;name:string;manager:boolean;verified?:true}>;
export type Direct = Readonly<{seq:string;body:string;at:string;mine:boolean}>;
const invalid=():never=>{throw Error('Conversa indisponível');};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x);
const seq=(x:unknown):x is string=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(x:unknown,max=120):x is string=>typeof x==='string'&&!!x.trim()&&[...x].length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x);
export const teamParams=(v:TeamQuery)=>({
  p_company:v.company,p_action:v.action,p_peer:v.peer??null,p_cursor:v.cursor??null,
  p_client:v.client??null,p_body:v.body??null,p_conversation:v.conversation??null,p_ids:v.ids??null
});
export function checkTeam(p:Record<string,string|null>){
 const {p_action:a,p_company:c,p_peer:r,p_cursor:k,p_client:i,p_body:b,p_conversation:v,p_ids:m}=p;
 if(!uuid(c))return invalid();
 if(a==='authors'&&uuid(v)&&typeof m==='string'&&m.length<=3699&&m.split(',').every(uuid)
    &&r===null&&k===null&&i===null&&b===null)return teamParams({action:a,company:c,conversation:v,ids:m});
 if(v!==null||m!==null)return invalid();
 if(a==='send'&&uuid(r)&&uuid(i)&&text(b,2000)&&k===null)return teamParams({action:a,company:c,peer:r,client:i,body:b});
 if(i!==null||b!==null)return invalid();
 if(a==='people'&&r===null&&(k===null||uuid(k)))return teamParams({action:a,company:c,cursor:k??undefined});
 if(a==='read'&&uuid(r)&&(k===null||seq(k)))return teamParams({action:a,company:c,peer:r,cursor:k??undefined});
 return invalid();
}
export function decodeTeam(query:TeamQuery,v:unknown){
 if(!record(v)||v.company!==query.company||!Array.isArray(v.items))return invalid();
 const seen=new Set<string>();
 function once(key:string){if(seen.has(key))invalid();seen.add(key);}
 if(query.action==='authors'){
   if(v.conversation!==query.conversation||v.items.length>100)return invalid();
   const ids=new Set(query.ids?.split(',')),names=new Map<string,string>(),verified=new Set<string>();
   for(const item of v.items){
    if(!record(item)||!uuid(item.id)||!ids.has(item.id)||!text(item.name))return invalid();
    once(item.id);names.set(item.id,item.name);if(item.verified===true)verified.add(item.id);
   }
   return {type:'authors' as const,names,verified};
 }
 if(query.action==='people'){
   if(v.items.length>40)return invalid();
   const people:Person[]=v.items.map(item=>{
    if(!record(item)||!uuid(item.id)||!text(item.name)||typeof item.manager!=='boolean')return invalid();
    once(item.id);return {id:item.id,name:item.name,manager:item.manager,...(item.verified===true?{verified:true as const}:{})};
   });
   return {type:'people' as const,people};
 }
 if(!uuid(v.peer)||v.peer!==query.peer||!text(v.name)||v.items.length>6)return invalid();
 const messages:Direct[]=v.items.map(item=>{
   if(!record(item)||!seq(item.seq)||!text(item.body,2000)||typeof item.at!=='string'||
     !Number.isFinite(Date.parse(item.at))||typeof item.mine!=='boolean')return invalid();
   once(item.seq);return {seq:item.seq,at:item.at,mine:item.mine,body:item.body};
 });
 return {type:'thread' as const,name:v.name,messages};
}
