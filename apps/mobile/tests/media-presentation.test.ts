import test from 'node:test';
import assert from 'node:assert/strict';
import {createMediaPresentation,mediaAppState} from '../src/media-presentation.ts';
import {createDemoSession} from '../src/demo-session.ts';
import {patient} from '../src/demo.ts';
function fixture(){const session=createDemoSession();const presentation=createMediaPresentation(session,'active');session.bindDispatch()({type:'enter',actor:patient});session.bindDispatch()({type:'company',id:'horizonte'});session.bindDispatch()({type:'open-conversation',conversationId:'horizonte-marina'});return {session,presentation,gate:presentation.gate};}
function deferred(){let resolve!:(v:"selected"|"cancelled"|"failed")=>void;const promise=new Promise<"selected"|"cancelled"|"failed">(yes=>{resolve=yes;});return {resolve,promise};}
test('session host preserves reveal during text updates but covers synchronously on company and logout',()=>{
 const {session,gate}=fixture();assert(gate.snapshot().covered);assert(gate.bind().reveal());
 session.bindDispatch()({type:'draft',conversationId:'horizonte-marina',text:'Fictício'});assert(gate.snapshot().mediaVisible);
 const old=gate.bind();session.bindDispatch()({type:'company',id:'vida'});assert(gate.snapshot().covered);assert.equal(old.reveal(),false);
 session.bindDispatch()({type:'open-conversation',conversationId:'vida-marina'});assert(gate.snapshot().covered);assert(gate.bind().reveal());
 session.bindDispatch()({type:'logout'});assert(gate.snapshot().covered);assert.equal(gate.bind().reveal(),false);
});
test('picker result survives background/resume without exposing content or reviving old controls',async()=>{
 const {presentation,gate}=fixture(),wait=deferred();gate.bind().reveal();const old=gate.bind();
 const pending=presentation.select(()=>wait.promise);assert(gate.snapshot().pickerPending);assert(gate.snapshot().covered);
 gate.setAppState('background');gate.setAppState('active');wait.resolve("selected");assert(await pending);
 assert(gate.snapshot().covered);assert.equal(old.canUse(),false);assert(gate.bind().reveal());assert.equal(gate.snapshot().previewOpen,false);
});
test('late picker completion cannot cover or reveal a new conversation',async()=>{
 const {session,presentation,gate}=fixture(),wait=deferred();const pending=presentation.select(()=>wait.promise);
 session.bindDispatch()({type:'company',id:'vida'});session.bindDispatch()({type:'open-conversation',conversationId:'vida-marina'});gate.bind().reveal();
 const next=gate.snapshot();wait.resolve("selected");assert.equal(await pending,false);assert.equal(gate.snapshot(),next);
});
test('cancelled and rejected selection stay covered, clear pending, and permit explicit retry',async()=>{
 const {presentation,gate}=fixture();assert.equal(await presentation.select(async()=>"cancelled"),false);assert(gate.snapshot().covered);assert(!gate.snapshot().pickerPending);
 assert.equal(await presentation.select(async()=>{throw Error('PRIVATE_FILE_PATH');}),false);assert.equal(gate.snapshot().lastPickerOutcome,'failed');assert(!JSON.stringify(gate.snapshot()).includes('PRIVATE'));
 assert(gate.bind().reveal());assert(await presentation.select(async()=>"selected"));assert(gate.snapshot().covered);
});
test('concurrent selection invokes only one file operation and disposal fences its completion',async()=>{
 const {presentation,gate}=fixture(),wait=deferred();let calls=0;const pending=presentation.select(()=>{calls++;return wait.promise;});
 assert.equal(await presentation.select(async()=>{calls++;return "selected";}),false);assert.equal(calls,1);
 presentation.dispose();wait.resolve("selected");assert.equal(await pending,false);assert(gate.snapshot().covered);assert.equal(await presentation.select(async()=>"selected"),false);
});
test('unknown native lifecycle values fail covered rather than assuming foreground',()=>{
 for(const value of ['extension','future',''])assert.equal(mediaAppState(value),'unknown');
 const {gate}=fixture();gate.bind().reveal();gate.setAppState(mediaAppState('extension'));assert(gate.snapshot().covered);assert.equal(gate.bind().reveal(),false);
});
