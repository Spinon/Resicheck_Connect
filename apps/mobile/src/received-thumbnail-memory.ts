import type {ImageDescriptor} from '../../../packages/chat-client/src/image-contract.ts';
import type {LocalImagePreview} from './local-image.ts';

// Bounds include the encoded thumbnail strings. Original blobs and files remain reader-owned.
type Saved = Readonly<{descriptor:ImageDescriptor;preview:LocalImagePreview}>;
const maxEntries=100;
const maxCharacters=512*1024;
export function createReceivedThumbnailMemory() {
  const recent=new Map<string,Saved>();
  let characters=0;
  function forget(key:string) {
    const old=recent.get(key);
    if(old){characters-=old.preview.uri.length;recent.delete(key);}
  }
  return {
    get:(key:string)=>recent.get(key),
    forget,
    forgetConversation(companyId:string,conversationId:string,messageId?:string){
      for(const [key,{descriptor:d}] of recent){
        if(d.companyId===companyId&&d.conversationId===conversationId&&(messageId===undefined||d.messageId===messageId))forget(key);
      }
    },
    clear(){recent.clear();characters=0;},
    remember(key:string,value:Saved){
      if(value.preview.uri.length>maxCharacters)return;
      forget(key);
      recent.set(key,value);
      characters+=value.preview.uri.length;
      while(recent.size>maxEntries||characters>maxCharacters)forget(recent.keys().next().value!);
    },
  };
}
