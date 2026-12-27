import {NativeModules} from 'react-native';
import {uuid} from 'expo-modules-core';
import {Directory,File,Paths} from 'expo-file-system';
import {createExpoLocalImage} from '../../src/expo-local-image.ts';
import {createExpoReceivedImage,createExpoThumbnail} from '../../src/expo-received-image.ts';
import {createNativeImageDigest} from '../../src/native-image-digest.ts';
import {nativeConversationCache} from '../../src/native-conversation-cache.ts';
import type {ImageReviewPort} from '../../src/image-review.ts';
export type Seen=Readonly<{where:string;colour:readonly number[]}>;
export type Probe=Readonly<{
 expect:(row:string,colour:readonly number[])=>void;
 reset:()=>void;
 scan:()=>Promise<readonly Seen[]>;
 describe:()=>Promise<readonly string[]>;
 stats:()=>Promise<Readonly<{frames:number;images:number;rows:number;transient:number;wrong:readonly string[]}>>;
 rowOnScreen:(row:string)=>Promise<boolean>;
 tapRow:(row:string)=>Promise<boolean>;tapLabel:(label:string)=>Promise<boolean>;fling:(velocity:number)=>Promise<boolean>;
}>;
// The same ports as previews/connected-membership-management.android.tsx.
export const probe=NativeModules.ImageIdentityQa as Probe;
export const digest=createNativeImageDigest(NativeModules.ConnectAudioDigest);
export const store=()=>nativeConversationCache(NativeModules.ConnectConversationCache);
export const createId=uuid.v4,createResource=createExpoReceivedImage,createThumbnail=createExpoThumbnail;
export const log=(event:string,value:unknown)=>console.warn('IMAGE_QA '+event+' '+JSON.stringify(value));
/** next() stands in for the system picker while the queue has a photo; null uses the real picker. */
let last='';
export function createPort(current:()=>boolean,next:()=>{name:string;bytes:Uint8Array}|null):ImageReviewPort{
 const real=createExpoLocalImage(current,stage=>{last=stage;},true);
 return {...real,async pick(){
  const chosen=next();if(!chosen)return real.pick();
  const folder=new Directory(Paths.cache,'image-qa-source');folder.create({intermediates:true,idempotent:true});
  // One reused path on purpose: a cache keyed by the source path would show the previous photo.
  const file=new File(folder,'escolhida.png');if(file.exists)file.delete();file.create();file.write(chosen.bytes);
  last='picked';
  try{return await real.importFile(file.uri,chosen.name);}catch(e){log('IMPORT_FAILED',{name:chosen.name,current:current(),exists:file.exists,size:file.size,bytes:chosen.bytes.length,error:String(e)});throw e;}
 },async prepare(source,mode){
  try{return await real.prepare(source,mode);}catch(e){log('PREPARE_FAILED',{name:source.name,mode,current:current(),last,error:String(e)});throw e;}
 }};
}
