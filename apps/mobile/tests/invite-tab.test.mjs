import test from 'node:test';
import assert from 'node:assert/strict';
import {createInviteTab} from '../src/web/invite-tab.ts';
import {createMembershipSecretLinkCodec} from '../../../packages/chat-client/src/membership-secret-link.ts';

const origin='https://connect.resicheck.com.br';
const link=createMembershipSecretLinkCodec({origin}).encode({
  kind:'staff',companyId:crypto.randomUUID(),inviteId:crypto.randomUUID(),token:'a'.repeat(64)
});
function setup(){
  const pending=[],frames=[],opened=[];
  let now=1000;
  function tab(initial){
    let stage=initial?'waiting-login':'entry',lease=initial?null:{};
    const listeners=new Set();
    const subscribe=fn=>{listeners.add(fn);return ()=>listeners.delete(fn);};
    const signal=()=>listeners.forEach(fn=>fn());
    const port={onmessage:null,postMessage(data){frames.push(structuredClone(data));},close(){}};
    const host={snapshot:()=>({stage}),subscribe,clear(){stage='idle';signal();},
      openUrl(url){opened.push(url===link);return true;}};
    const tabs=createInviteTab({host,initial,lease:()=>lease,subscribe,now:()=>now,connect:()=>port});
    pending.push(tabs);
    return {tabs,deliver:data=>port.onmessage({data}),stage(value){stage=value;signal();},
      replace(){lease={};signal();}};
  }
  const sender=tab(link),recipient=tab(null);
  return {sender,recipient,frames,opened,expire(){now+=90001;},
    async offer(){
      await recipient.tabs.receive();await sender.deliver(frames.at(-1));
      const view=sender.tabs.snapshot();assert.equal(view.step,'offer');
      assert.equal(view.label,recipient.tabs.snapshot().label);
      return view;
    },
    close(){for(const t of pending)t.dispose();}};
}
test('only the selected tab reviews the invitation once, after explicit actions and the same lease',async()=>{
  const f=setup();
  try{
    const v=await f.offer();
    f.recipient.stage('paused');await f.sender.tabs.send(v);
    assert.deepEqual(f.frames.map(x=>x.type),['offer','invite']);
    for(const frame of f.frames){
      assert(!JSON.stringify(frame).includes('token'));
      assert(!new TextDecoder().decode(frame.bytes).includes(link));
    }
    await f.recipient.deliver(f.frames[1]);
    assert.equal(f.recipient.tabs.snapshot().step,'received');
    assert.deepEqual(f.opened,[]);
    f.recipient.stage('idle');
    await f.recipient.tabs.review();await f.recipient.tabs.review();
    assert.deepEqual(f.opened,[true]);
  }finally{f.close();}
});
for(const reason of ['changed lease','expired','cancelled','left entry','signed in elsewhere']){
 test('no review on '+reason,async()=>{
   const f=setup();
   try{
     const v=await f.offer();
     if(reason==='signed in elsewhere')f.sender.replace();
     await f.sender.tabs.send(v);
     if(reason==='signed in elsewhere'){assert.equal(f.frames.length,1);return;}
     await f.recipient.deliver(f.frames[1]);
     if(reason==='changed lease')f.recipient.replace();
     if(reason==='expired')f.expire();
     if(reason==='cancelled')f.recipient.tabs.cancel();
     if(reason==='left entry')f.recipient.stage('idle');
     await f.recipient.tabs.review();assert.deepEqual(f.opened,[]);
   }finally{f.close();}
 });
}
test('a stale click cannot send to a newly selected tab',async()=>{
 const f=setup();
 try{
   const old=await f.offer();
   f.recipient.tabs.cancel();await f.offer();
   await f.sender.tabs.send(old);assert.deepEqual(f.frames.map(x=>x.type),['offer','offer']);
 }finally{f.close();}
});
