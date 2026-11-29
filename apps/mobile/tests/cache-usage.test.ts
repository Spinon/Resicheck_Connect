import assert from 'node:assert/strict';
import test from 'node:test';
import {createConversationCache} from '../src/conversation-cache.ts';
import type {CacheRecordState} from '../src/cache-record-store.ts';

test('storage settings count mixed records, reflect eviction and clear totals on logout',async()=>{
  const user='aaaaaaaa-0000-4000-8000-000000000001';
  let state:CacheRecordState={generation:user,automatic:false,limitMb:64,limitBytes:64*1048576,
    availableBytes:null,migrated:true,records:[
      {key:'p/1',kind:'page',bytes:11,at:1},{key:'i/2',kind:'image',bytes:23,at:2},
      {key:'a/3',kind:'audio',bytes:17,at:3},{key:'i/4',kind:'image',bytes:5,at:4}]};
  const cache=createConversationCache({read:async()=>null,write:async()=>{},records:{
    open:async()=>state,get:async()=>null,apply:async()=>state}});
  const usage=()=>{
    const {bytes,messageBytes,audioBytes,imageBytes,conversations,audios,images}=cache.snapshot();
    return {bytes,messageBytes,audioBytes,imageBytes,conversations,audios,images};
  };
  const observed:ReturnType<typeof usage>[]=[];
  const stop=cache.subscribe(()=>observed.push(usage()));
  await cache.bind(user);
  assert.deepEqual(observed.at(-1),{bytes:56,messageBytes:11,audioBytes:17,imageBytes:28,conversations:1,audios:1,images:2});
  state={...state,records:state.records.slice(2)};
  await cache.page({userId:user,companyId:user,conversationId:user});
  assert.deepEqual(observed.at(-1),{bytes:22,messageBytes:0,audioBytes:17,imageBytes:5,conversations:0,audios:1,images:1});
  await cache.logout();
  assert.deepEqual(observed.at(-1),{bytes:0,messageBytes:0,audioBytes:0,imageBytes:0,conversations:0,audios:0,images:0});
  stop();
});

test('image lookup matches only current scoped metadata and observes removal without reading bytes',async()=>{
  const id=(n:number)=>'ab054000-0000-4000-8000-'+String(n).padStart(12,'0');
  const scope={userId:id(1),companyId:id(2),conversationId:id(3)};
  const message=id(4);
  const key='i/'+scope.companyId+'/'+scope.conversationId+'/'+message;
  let state:CacheRecordState={generation:id(5),automatic:false,limitMb:64,limitBytes:64*1048576,
    availableBytes:null,migrated:true,records:[{key,kind:'image',bytes:12,at:1}]};
  let byteReads=0;
  const cache=createConversationCache({read:async()=>null,write:async()=>{},records:{
    open:async()=>state,apply:async()=>state,get:async()=>{byteReads++;return null;}
  }});
  await cache.bind(scope.userId);
  assert.equal(await cache.hasImage(scope,message),true);
  for(const field of ['companyId','conversationId','userId'] as const){
    assert.equal(await cache.hasImage({...scope,[field]:id(6)},message),false);
  }
  assert.equal(await cache.hasImage(scope,'invalid'),false);
  state={...state,records:[]};
  assert.equal(await cache.hasImage(scope,message),false);
  assert.equal(byteReads,0);
});
