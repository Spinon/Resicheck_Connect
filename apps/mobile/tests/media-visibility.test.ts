import test from 'node:test';import assert from 'node:assert/strict';
import {createMediaVisibility,type MediaPickerTicket} from '../src/media-visibility.ts';

test('starts covered, requires explicit foreground reveal and separate modal action',()=>{
 const gate=createMediaVisibility(()=>true,'active');assert.equal(gate.snapshot().mediaVisible,false);
 assert.equal(gate.bind().openModal(),false);assert(gate.bind().reveal());assert(gate.snapshot().mediaVisible);assert.equal(gate.snapshot().modalVisible,false);
 assert(gate.bind().openModal());assert(gate.snapshot().modalVisible);assert(gate.bind().closeModal());assert.equal(gate.snapshot().modalVisible,false);
});
test('background hides media and modal; resume neither reveals nor reopens; old controls stay invalid',()=>{
 const gate=createMediaVisibility(()=>true,'active');gate.bind().reveal();const old=gate.bind();old.openModal();
 gate.setAppState('inactive');assert.equal(gate.snapshot().mediaVisible,false);assert.equal(gate.snapshot().modalVisible,false);
 gate.setAppState('background');gate.setAppState('active');assert.equal(gate.snapshot().mediaVisible,false);assert.equal(old.openModal(),false);assert.equal(old.reveal(),false);
 assert(gate.bind().reveal());assert.equal(gate.snapshot().modalVisible,false);assert.equal(old.openModal(),false);
});
test('OS picker ticket survives inactive/background transitions but selected result remains covered',()=>{
 const gate=createMediaVisibility(()=>true,'active'),ticket=gate.bind().beginPicker()!;
 assert(gate.snapshot().pickerPending);gate.setAppState('inactive');gate.setAppState('background');gate.setAppState('active');
 assert.equal(gate.bind().reveal(),false);assert(gate.settlePicker(ticket,'selected'));assert.equal(gate.snapshot().pickerPending,false);
 assert.equal(gate.snapshot().lastPickerOutcome,'selected');assert.equal(gate.snapshot().mediaVisible,false);assert.equal(gate.snapshot().modalVisible,false);
 assert(gate.bind().reveal());assert.equal(gate.snapshot().modalVisible,false);
});
test('late selected callback while background cannot display anything on arrival or resume',()=>{
 const gate=createMediaVisibility(()=>true,'active'),ticket=gate.bind().beginPicker()!;gate.setAppState('background');
 assert(gate.settlePicker(ticket,'selected'));assert.equal(gate.snapshot().mediaVisible,false);assert.equal(gate.bind().reveal(),false);
 gate.setAppState('active');assert.equal(gate.snapshot().mediaVisible,false);assert.equal(gate.snapshot().modalVisible,false);
});
test('cancelled and failed picker outcomes never reveal and allow a new explicit selection',()=>{
 for(const outcome of ['cancelled','failed'] as const){const gate=createMediaVisibility(()=>true,'active'),ticket=gate.bind().beginPicker()!;
  assert(gate.settlePicker(ticket,outcome));assert.equal(gate.snapshot().lastPickerOutcome,outcome);assert.equal(gate.snapshot().mediaVisible,false);
  assert(gate.bind().beginPicker());assert.equal(gate.snapshot().lastPickerOutcome,null);}
});
test('duplicate/forged picker completion cannot replace or reveal the accepted result',()=>{
 const gate=createMediaVisibility(()=>true,'active'),ticket=gate.bind().beginPicker()!;
 assert.equal(gate.settlePicker({} as MediaPickerTicket,'selected'),false);assert(gate.snapshot().pickerPending);
 assert.equal(gate.bind().beginPicker(),null);assert(gate.settlePicker(ticket,'selected'));
 const accepted=gate.snapshot();assert.equal(gate.settlePicker(ticket,'cancelled'),false);assert.equal(gate.snapshot(),accepted);
});
test('scope expiry rejects late result; gate has no authority to retain its private file',()=>{
 let current=true;const gate=createMediaVisibility(()=>current,'active'),ticket=gate.bind().beginPicker()!;current=false;
 assert.equal(gate.settlePicker(ticket,'selected'),false);assert.equal(gate.snapshot().mediaVisible,false);assert.equal(gate.snapshot().pickerPending,false);
 current=true;assert.equal(gate.bind().reveal(),false);assert.equal(gate.settlePicker(ticket,'selected'),false);
});
test('tickets and callbacks from one conversation cannot affect another gate',()=>{
 const old=createMediaVisibility(()=>true,'active'),ticket=old.bind().beginPicker()!,actions=old.bind();old.revoke();
 const next=createMediaVisibility(()=>true,'active'),nextTicket=next.bind().beginPicker()!;
 assert.equal(next.settlePicker(ticket,'selected'),false);assert(next.snapshot().pickerPending);assert.equal(actions.reveal(),false);
 assert(next.settlePicker(nextTicket,'cancelled'));assert.equal(next.snapshot().mediaVisible,false);
});
test('Android blur covers an active app; focus cannot reopen; picker survives this transient blur',()=>{
 const gate=createMediaVisibility(()=>true,'active');gate.bind().reveal();gate.bind().openModal();gate.setFocused(false);
 assert.equal(gate.snapshot().appState,'active');assert.equal(gate.snapshot().mediaVisible,false);assert.equal(gate.snapshot().modalVisible,false);
 gate.setFocused(true);assert.equal(gate.snapshot().mediaVisible,false);const ticket=gate.bind().beginPicker()!;
 gate.setFocused(false);gate.setFocused(true);assert(gate.settlePicker(ticket,'selected'));assert.equal(gate.snapshot().mediaVisible,false);
});
test('reveal invalidates old modal intents so an asynchronous old button cannot open after it',()=>{
 const gate=createMediaVisibility(()=>true,'active'),beforeReveal=gate.bind();assert(beforeReveal.reveal());assert.equal(beforeReveal.openModal(),false);
 const old=gate.bind();assert(old.openModal());assert(gate.bind().hide());assert(gate.bind().reveal());assert.equal(old.openModal(),false);
});
test('unknown initial AppState is covered and refuses work until authoritative active signal',()=>{
 const gate=createMediaVisibility(()=>true);assert.equal(gate.bind().beginPicker(),null);assert.equal(gate.bind().reveal(),false);
 const before=gate.bind();gate.setAppState('active');assert.equal(before.reveal(),false);assert(gate.bind().reveal());
});
test('dispose invalidates pending work, refuses lifecycle updates and never exposes data',()=>{
 const gate=createMediaVisibility(()=>true,'active'),ticket=gate.bind().beginPicker()!;gate.dispose();
 assert.equal(gate.settlePicker(ticket,'selected'),false);assert.equal(gate.setAppState('active'),false);assert.equal(gate.bind().reveal(),false);
 assert.equal(gate.snapshot().mediaVisible,false);assert(!JSON.stringify(gate.snapshot()).includes('uri'));
});
test('listener or capability errors cannot prevent privacy cover or leak technical details',()=>{
 const gate=createMediaVisibility(()=>true,'active');gate.subscribe(()=>{throw Error('SYNTHETIC_PRIVATE');});gate.bind().reveal();
 assert(gate.setAppState('inactive'));assert.equal(gate.snapshot().mediaVisible,false);assert(!JSON.stringify(gate.snapshot()).includes('SYNTHETIC_PRIVATE'));
 const failed=createMediaVisibility(()=>{throw Error('SYNTHETIC_PRIVATE');},'active');assert.equal(failed.bind().beginPicker(),null);assert.equal(failed.snapshot().mediaVisible,false);
});
test('host records lifecycle before a scope exists and can then select a conversation',()=>{
 const gate=createMediaVisibility();assert(gate.setAppState('active'));assert.equal(gate.bind().canUse(),false);
 assert(gate.selectScope({token:Object.freeze({}),current:()=>true}));assert(gate.snapshot().covered);assert(gate.bind().reveal());assert(gate.bind().canUse());
});
test('same immutable scope token preserves a live picker and visual bindings across rerenders',()=>{
 const gate=createMediaVisibility(),token=Object.freeze({});gate.setAppState('active');gate.selectScope({token,current:()=>true});gate.bind().reveal();
 const actions=gate.bind();assert(actions.canUse());gate.selectScope({token,current:()=>true});assert(actions.canUse());
 const ticket=actions.beginPicker()!;gate.selectScope({token,current:()=>true});gate.setAppState('background');gate.setAppState('active');
 assert(actions.settlePicker(ticket));assert(gate.snapshot().covered);assert.equal(gate.snapshot().previewOpen,false);
});
test('scope replacement rejects stale action and picker completion, including a new ticket',()=>{
 const gate=createMediaVisibility(undefined,'active');gate.selectScope({token:1,current:()=>true});gate.bind().reveal();
 const old=gate.bind(),oldTicket=old.beginPicker()!;gate.selectScope({token:2,current:()=>true});
 const current=gate.bind(),newTicket=current.beginPicker()!;
 assert.equal(old.settlePicker(oldTicket),false);assert.equal(old.settlePicker(newTicket),false);assert.equal(old.canUse(),false);
 assert(gate.snapshot().pickerPending);assert(current.settlePicker(newTicket,'cancelled'));assert(gate.snapshot().covered);
});
test('revocation and later scope activation cannot revive old controls or force new preview open',()=>{
 const gate=createMediaVisibility(undefined,'active');gate.selectScope({token:1,current:()=>true});gate.bind().reveal();const old=gate.bind();
 assert(old.openPreview());assert(gate.snapshot().previewOpen);gate.selectScope(null);assert(gate.snapshot().covered);
 gate.selectScope({token:2,current:()=>true});gate.bind().reveal();assert.equal(old.openPreview(),false);assert.equal(old.closePreview(),false);
 assert.equal(gate.snapshot().previewOpen,false);assert(gate.bind().canUse());
});
test('old canUse remains false after resume and explicit reveal in the same scope',()=>{
 const gate=createMediaVisibility(()=>true,'active');gate.bind().reveal();const old=gate.bind();assert(old.canUse());
 gate.setAppState('inactive');gate.setAppState('active');assert.equal(old.canUse(),false);gate.bind().reveal();assert.equal(old.canUse(),false);assert(gate.bind().canUse());
});
test('null runtime ticket without pending picker is refused',()=>{
 const gate=createMediaVisibility(()=>true,'active');assert.equal(gate.settlePicker(null as unknown as MediaPickerTicket,'selected'),false);
 assert.equal(gate.snapshot().lastPickerOutcome,null);
});
test('synchronous scope revocation during beginPicker cannot return another scope ticket',()=>{
 const gate=createMediaVisibility(()=>true,'active');let revoked=false;
 gate.subscribe(()=>{if(!revoked&&gate.snapshot().pickerPending){revoked=true;gate.selectScope(null);}});
 assert.equal(gate.bind().beginPicker(),null);assert(gate.snapshot().covered);assert.equal(gate.snapshot().pickerPending,false);
});
