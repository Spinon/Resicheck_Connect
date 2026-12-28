import test from 'node:test';import assert from 'node:assert/strict';import{createIdleInboxUpdate}from '../src/inbox-freshness.ts';
function clock(){let callback=null,cancelled=false;return{schedule:(fn,ms)=>{assert.equal(ms,1500);callback=fn;return()=>cancelled=true;},fire:()=>{if(!cancelled)callback();},late:()=>callback()};}
const tick=()=>new Promise(r=>setImmediate(r));
test('idle inbox performs exactly one read refresh and reports failure without automatic retry',async()=>{
 const c=clock();let reads=0,failures=0;const watch=createIdleInboxUpdate({current:()=>true,refresh:async()=>{reads++;return true;},schedule:c.schedule,failed:()=>failures++});assert.equal(reads,0);c.fire();c.late();await tick();assert.equal(reads,1);assert.equal(failures,0);watch.dispose();
 const failedClock=clock(),failed=createIdleInboxUpdate({current:()=>true,refresh:async()=>{reads++;throw Error('Synthetic network failure');},schedule:failedClock.schedule,failed:()=>failures++});failedClock.fire();await tick();failedClock.late();assert.equal(reads,2);assert.equal(failures,1);failed.dispose();
});
test('touch/search/context/background invalidation or disposal prevents refresh and late settlement cannot signal another owner',async()=>{
 const c=clock();let current=true,reads=0,failures=0,resolve;const opts={current:()=>current,refresh:async()=>{reads++;return await new Promise(r=>resolve=r);},schedule:c.schedule,failed:()=>failures++};
 const invalid=createIdleInboxUpdate(opts);current=false;c.fire();assert.equal(reads,0);invalid.dispose();current=true;const stoppedClock=clock(),stopped=createIdleInboxUpdate({...opts,schedule:stoppedClock.schedule});stopped.dispose();stoppedClock.late();assert.equal(reads,0);
 const lateClock=clock(),late=createIdleInboxUpdate({...opts,schedule:lateClock.schedule});lateClock.fire();assert.equal(reads,1);late.dispose();resolve(false);await tick();assert.equal(failures,0);
});
