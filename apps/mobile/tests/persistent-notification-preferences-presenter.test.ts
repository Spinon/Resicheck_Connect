import test from 'node:test';
import assert from 'node:assert/strict';
import {presentPersistentNotificationPreferences,notificationPrivacyFromTrack} from '../src/persistent-notification-preferences-presenter.ts';
import type {PersistentNotificationPreferencesView as View} from '../src/persistent-notification-preferences-host.ts';
function fixture(patch:Partial<View>={}){
  let view:View=Object.freeze({scopeKey:1,stage:'ready',ready:true,busy:false,privacy:1,filter:null,revision:0,stagedPrivacy:1,stagedFilter:null,dirty:false,...patch}),back=0;
  const calls:string[]=[];
  const update=(patch:Partial<View>)=>{view=Object.freeze({...view,...patch});};
  const host={snapshot:()=>view,setPrivacy:(value:unknown)=>{calls.push('privacy:'+value);update({stagedPrivacy:value as View['stagedPrivacy'],dirty:true});return true;},
    setFilter:(value:unknown)=>{calls.push('filter:'+value);update({stagedFilter:value as View['stagedFilter'],dirty:true});return true;},
    save:async()=>{calls.push('save');update({stage:'saving',ready:false,busy:true});return true;},retry:async()=>{calls.push('retry');update({stage:'saving',ready:false,busy:true});return true;},
    reload:async()=>{calls.push('reload');update({stage:'loading',ready:false,busy:true});return true;},cancel:()=>{calls.push('cancel');update({dirty:false,stagedPrivacy:view.privacy,stagedFilter:view.filter});return true;}};
  const present=()=>presentPersistentNotificationPreferences({host,snapshot:view,onBack:()=>{back++;}});
  return{host,present,update,calls,back:()=>back};
}

test('every not-ready fallback remains unconfirmed rather than displayed as loaded/saved defaults',()=>{
  for(const stage of ['inactive','loading','saving','uncertain','reload-required','unavailable'] as const){
    const f=fixture({stage,ready:false,busy:stage==='loading'||stage==='saving',privacy:1,filter:null,revision:null});
    const p=f.present();assert.equal(p.loaded,null);assert.equal(p.canEdit,false);assert.equal(p.canSave,false);assert(!p.message.includes('Preferências carregadas.'));
    if(stage==='inactive'||stage==='loading')assert.equal(p.staged,null);
    assert(p.actions.back());assert.equal(f.back(),1);
  }
});

test('loaded values and staged edits stay separate and save is enabled only for a current dirty snapshot',async()=>{
  const f=fixture();const loaded=f.present();assert.equal(loaded.stage,'loaded');assert.deepEqual(loaded.loaded,{privacy:1,filter:null});assert.equal(loaded.canSave,false);
  assert(loaded.actions.setPrivacy(3));assert.equal(await loaded.actions.save(),false);const changed=f.present();assert.equal(changed.stage,'staged');assert.deepEqual(changed.loaded,{privacy:1,filter:null});assert.deepEqual(changed.staged,{privacy:3,filter:null});
  assert.equal(changed.canSave,true);assert.equal(changed.canReload,false);assert(await changed.actions.save());assert.equal(await changed.actions.save(),false);assert.deepEqual(f.calls,['privacy:3','save']);
});

test('account/lease scope replacement invalidates all captured actions while Back still works after disposal',async()=>{
  const f=fixture({dirty:true,stagedPrivacy:4,stagedFilter:'all'}),old=f.present();f.update({scopeKey:2});
  assert.equal(old.actions.setPrivacy(2),false);assert.equal(old.actions.setFilter('important'),false);assert.equal(old.actions.discard(),false);assert.equal(await old.actions.save(),false);assert.equal(await old.actions.reload(),false);assert.equal(await old.actions.retry(),false);assert.equal(f.calls.length,0);
  f.host.snapshot=()=>{throw Error('Private disposed detail');};assert(old.actions.back());assert.equal(f.back(),1);
});

test('another edit in the same scope invalidates stale radio/save/discard callbacks',async()=>{
  const f=fixture({dirty:true,stagedPrivacy:2}),old=f.present();assert(old.actions.setFilter('important'));
  assert.equal(old.actions.setPrivacy(4),false);assert.equal(old.actions.discard(),false);assert.equal(await old.actions.save(),false);assert.deepEqual(f.calls,['filter:important']);
  const current=f.present();assert(current.actions.discard());assert.equal(f.present().stage,'loaded');assert.equal(current.actions.discard(),false);
});

test('uncertain allows only explicit same-operation retry, never a new save/rebase/discard',async()=>{
  const f=fixture({stage:'uncertain',ready:false,busy:false,privacy:1,filter:null,revision:null,stagedPrivacy:4,stagedFilter:'important',dirty:true}),p=f.present();
  assert.equal(p.canRetry,true);assert.equal(p.canReload,false);assert.equal(p.actions.setPrivacy(1),false);assert.equal(p.actions.setFilter(null),false);assert.equal(await p.actions.save(),false);assert.equal(p.actions.discard(),false);
  assert(await p.actions.retry());assert.equal(await p.actions.retry(),false);assert.deepEqual(f.calls,['retry']);
  f.update({scopeKey:3,stage:'uncertain',busy:false});assert.equal(await p.actions.retry(),false);
});

test('loading/saving can stop waiting and always navigate back without interpreting cancellation as rollback',()=>{
  for(const stage of ['loading','saving'] as const){const f=fixture({stage,ready:false,busy:true,stagedPrivacy:3,stagedFilter:'all'}),p=f.present();
    assert.equal(p.canCancelWait,true);assert.equal(p.actions.setPrivacy(2),false);assert(p.actions.cancelWait());assert.equal(p.actions.cancelWait(),false);assert(p.actions.back());assert.equal(f.back(),1);assert.deepEqual(f.calls,['cancel']);
  }
});

test('reload-required/unavailable expose explicit load but no fallback edits or save',async()=>{
  for(const stage of ['reload-required','unavailable'] as const){const f=fixture({stage,ready:false,busy:false,revision:null}),p=f.present();
    assert.equal(p.canReload,true);assert.equal(p.loaded,null);assert.equal(p.staged,null);assert.equal(p.actions.setFilter('all'),false);assert.equal(await p.actions.save(),false);
    assert(await p.actions.reload());assert.equal(await p.actions.reload(),false);assert.deepEqual(f.calls,['reload']);
  }
});

test('invalid values and arbitrary thrown details produce only false results, never private presenter text',async()=>{
  const f=fixture({dirty:true,stagedPrivacy:2}),p=f.present();for(const value of [0,5,'2',NaN,null])assert.equal(p.actions.setPrivacy(value),false);for(const value of ['none','ALL',false,undefined])assert.equal(p.actions.setFilter(value),false);assert.equal(f.calls.length,0);
  f.host.save=async()=>{throw Error('Synthetic private failure');};assert.equal(await p.actions.save(),false);assert(!JSON.stringify(p).includes('Synthetic private failure'));
  const back=presentPersistentNotificationPreferences({host:f.host,snapshot:f.host.snapshot(),onBack:()=>{throw Error('Synthetic private navigation failure');}});assert.equal(back.actions.back(),false);
});

test('projection of an already obsolete snapshot hides its loaded state and rejects its settings actions',async()=>{
  const f=fixture({privacy:4,filter:'all',stagedPrivacy:4,stagedFilter:'all'}),old=f.host.snapshot();f.update({scopeKey:2});
  const p=presentPersistentNotificationPreferences({host:f.host,snapshot:old,onBack:()=>{}});assert.equal(p.stage,'unavailable');assert.equal(p.loaded,null);assert.equal(p.staged,null);assert.equal(p.canReload,false);assert.equal(await p.actions.reload(),false);assert(p.actions.back());
});

test('four-step touch track clamps endpoints and rejects invalid layout without changing settings',()=>{
  assert.deepEqual([-50,0,100,200,300,400].map(x=>notificationPrivacyFromTrack(x,300)),[1,1,2,3,4,4]);
  for(const [x,width] of [[0,0],[0,-1],[NaN,300],[Infinity,300],[100,NaN],[100,Infinity]])assert.equal(notificationPrivacyFromTrack(x,width),null);
  const f=fixture(),p=f.present(),value=notificationPrivacyFromTrack(200,300);assert(p.actions.setPrivacy(value));assert.deepEqual(f.calls,['privacy:3']);assert.equal(p.actions.setPrivacy(notificationPrivacyFromTrack(300,300)),false);
});
