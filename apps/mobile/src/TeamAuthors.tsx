import React,{createContext,useContext,useEffect,useState} from 'react';
import type {createMembershipHost} from './membership-host.ts';
import type {HistoryMessage} from '../../../packages/chat-client/src/text-history.ts';
export type AuthorDirectory=Pick<ReturnType<typeof createMembershipHost>,'team'>;
const empty=new Map<string,string>();
const Authors=createContext<ReadonlyMap<string,string>>(empty);
export const useStaffName=(id:string)=>useContext(Authors).get(id);
export function TeamAuthors({directory,messages,children}:{directory?:AuthorDirectory;messages:readonly HistoryMessage[];children:React.ReactNode}){
 const items=messages.filter(m=>m.senderRole==='staff'&&!m.removedScope);
 const company=items[0]?.companyId,conversation=items[0]?.conversationId;
 const key=items.filter(m=>m.companyId===company&&m.conversationId===conversation).map(m=>m.id).join(',');
 const [state,save]=useState<{directory:AuthorDirectory;company:string;conversation:string;names:Map<string,string>}>();
 const names=state&&state.directory===directory&&state.company===company&&state.conversation===conversation?state.names:empty;
 useEffect(()=>{
   if(!key||!directory?.team)return;
   const ac=new AbortController();
   const requested=key.split(','),next=new Map<string,string>(),missing:string[]=[];
   for(const id of requested){const name=names.get(id);if(name)next.set(id,name);else missing.push(id);}
   void (async()=>{
    for(let i=0;i<missing.length;i+=100){
     const ids=missing.slice(i,i+100).join(',');
     const result=await directory.team({action:'authors',company,conversation,ids},ac.signal);
     if(ac.signal.aborted)return;
     if(result?.type!=='authors')break;
     for(const [id,name]of result.names)next.set(id,name);
    }
    if(!ac.signal.aborted)save({directory,company,conversation,names:next});
   })().catch(()=>{});
   return ()=>ac.abort();
 },[directory,company,conversation,key]);
 return <Authors.Provider value={names}>{children}</Authors.Provider>;
}
