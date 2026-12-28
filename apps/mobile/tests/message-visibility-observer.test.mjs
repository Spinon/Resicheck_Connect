import test from 'node:test';import assert from 'node:assert/strict';import {createMessageVisibilityObserver} from '../src/message-visibility-proof.ts';
const id=n=>'5b000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(enabled=true){let now=0,owner={},allowed=true,hold=false,pending=[],reads=0;const jobs=new Map();let seq=0;const output=[];
 const viewport={measureInWindow:done=>done(0,100,400,400)},node={measureInWindow:done=>{reads++;if(hold)pending.push(done);else done(0,150,300,100);}};
 const observer=createMessageVisibilityObserver({enabled,current:()=>owner,allowed:()=>allowed,viewport:()=>viewport,now:()=>now,schedule:(fn,ms)=>{const key=++seq;jobs.set(key,{fn,at:now+ms});return()=>jobs.delete(key);},seen:ids=>output.push(ids)});
 return{observer,node,output,jobs,get reads(){return reads;},advance(ms){const target=now+ms;while(true){const next=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>target)break;jobs.delete(next[0]);now=next[1].at;next[1].fn();}now=target;},swap(){owner={};},allow(v){allowed=v;},hold(v){hold=v;},release(){const callbacks=pending;pending=[];callbacks.forEach(done=>done(0,150,300,100));}};
}
test('candidate collector is inert when disabled and emits only exact fully visible IDs after dwell, once per observation',()=>{
 const off=fixture(false);off.observer.attach(id(1),off.node);off.observer.setActive(true);off.advance(5000);assert.equal(off.reads,0);assert.deepEqual(off.output,[]);off.observer.dispose();
 const f=fixture();f.observer.attach(id(1),f.node);f.observer.attach(id(2),{measureInWindow:done=>done(0,450,300,100)});f.observer.setActive(true);f.advance(1399);assert.deepEqual(f.output,[]);f.advance(1);assert.deepEqual(f.output,[[id(1)]]);assert(Object.isFrozen(f.output[0]));f.observer.invalidate();f.advance(2000);assert.equal(f.output.length,1);f.observer.dispose();assert.equal(f.jobs.size,0);
});
test('scroll/layout invalidation, pause, owner change, coverage and late measurements cannot emit stale visibility',()=>{
 for(const interrupt of [f=>f.observer.invalidate(),f=>f.observer.setActive(false),f=>f.swap(),f=>f.allow(false),f=>f.observer.attach(id(1),null),f=>f.observer.dispose()]){
  const f=fixture();f.observer.attach(id(1),f.node);f.observer.setActive(true);f.advance(300);interrupt(f);f.advance(1100);assert.deepEqual(f.output,[]);f.observer.dispose();
 }
 const late=fixture();late.observer.attach(id(1),late.node);late.observer.setActive(true);late.advance(300);late.hold(true);late.advance(1350);late.release();assert.deepEqual(late.output,[]);late.observer.dispose();assert.equal(late.jobs.size,0);
});

import{safelyMeasureView}from '../src/safe-view-measurement.ts';
test('removed native view and throwing lifecycle guards fail closed without a timer exception',()=>{
 for(const broken of ['node','owner','allowed','viewport']){
  let now=0;const jobs=[];const output=[];let fail=true;const owner={};
  const viewport={measureInWindow:done=>done(0,0,300,400)};
  const node={measureInWindow:done=>{if(fail&&broken==='node')throw Error('retired native view');done(0,100,250,80);}};
  const observer=createMessageVisibilityObserver({enabled:true,current:()=>{if(fail&&broken==='owner')throw Error('retired owner');return owner;},allowed:()=>{if(fail&&broken==='allowed')throw Error('retired attention');return true;},viewport:()=>{if(fail&&broken==='viewport')throw Error('retired viewport');return viewport;},now:()=>now,schedule:(fn,ms)=>{const job={fn,at:now+ms,active:true};jobs.push(job);return()=>{job.active=false;};},seen:ids=>output.push(ids)});
  const advance=ms=>{const end=now+ms;while(true){const job=jobs.filter(j=>j.active&&j.at<=end).sort((a,b)=>a.at-b.at)[0];if(!job)break;job.active=false;now=job.at;assert.doesNotThrow(job.fn);}now=end;};
  observer.attach(id(5),node);observer.setActive(true);advance(2000);assert.deepEqual(output,[]);observer.dispose();
  // A fresh mounted owner can observe again; errors never count as visibility.
  fail=false;
 }
 let active=true,callback;const view={measureInWindow:done=>{callback=done;}};let accepted=0;
 assert.equal(safelyMeasureView(view,()=>active,()=>accepted++),true);active=false;callback(0,0,20,20);assert.equal(accepted,0);
 assert.equal(safelyMeasureView({measureInWindow(){throw Error('removed');}},()=>true,()=>accepted++),false);
 assert.equal(safelyMeasureView(view,()=>{throw Error('retired');},()=>accepted++),false);assert.equal(accepted,0);
});


test('full retained history can observe latest and old visible candidates beyond64 without treating hints as read proof',()=>{
 const f=fixture();let measured=0;const good={measureInWindow:done=>{measured++;done(0,150,300,100);}},covered={measureInWindow:done=>{measured++;done(0,480,300,100);}};
 f.observer.setCandidates([]);for(let n=1;n<=1000;n++)f.observer.attach(id(n),n===999?covered:good);f.observer.setActive(true);f.advance(2000);assert.equal(measured,0);assert.deepEqual(f.output,[]);
 f.observer.setCandidates([id(998),id(999),id(1000)]);f.advance(1400);assert.deepEqual(f.output,[[id(998),id(1000)]]);assert.equal(measured,5,'Two visible candidates measured twice; covered candidate stops after first geometry');
 f.observer.setCandidates([id(1),id(2)]);f.advance(1400);assert.deepEqual(f.output[1],[id(1),id(2)],'Old visible history remains observable');
 f.observer.setCandidates([id(3)]);f.advance(300);f.swap();f.advance(1400);assert.equal(f.output.length,2);f.observer.dispose();assert.equal(f.jobs.size,0);
});
