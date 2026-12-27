import test from 'node:test';import assert from 'node:assert/strict';
import {createSyntheticPersistentNotificationRuntime} from '../previews/synthetic-persistent-notification-runtime.ts';
function fixture(){let id=0;return createSyntheticPersistentNotificationRuntime((v,status=200)=>new Response(status===204?null:JSON.stringify(v),{status,headers:{'content-type':'application/json'}}),()=>`80000000-0000-4000-8000-${String(++id).padStart(12,'0')}`);}
async function idle(r:ReturnType<typeof fixture>){for(let n=0;n<80;n++){if(!r.preferences.snapshot().busy)return;await new Promise(resolve=>setImmediate(resolve));}throw Error('Fixture did not settle');}
test('composed provider, verified lease and preferences reload saved state after a new login',async t=>{
 const r=fixture();t.after(()=>r.dispose());assert.equal(await r.auth.signIn('first@example.invalid','syntheticpass'),true);await idle(r);
 assert.equal(r.preferences.snapshot().ready,true);assert.equal(r.preferences.snapshot().filter,null);
 r.preferences.setPrivacy(3);r.preferences.setFilter('important');assert.equal(await r.preferences.save(),true);
 assert.equal(r.preferences.snapshot().revision,1);assert.equal(r.counts().writes,1);
 await r.auth.signOut();assert.equal(r.preferences.snapshot().ready,false);
 assert.equal(await r.auth.signIn('first@example.invalid','syntheticpass'),true);await idle(r);
 assert.equal(r.preferences.snapshot().privacy,3);assert.equal(r.preferences.snapshot().filter,'important');assert.equal(r.counts().writes,1);
});
test('lost acknowledgement traverses injected HTTP and retries the same intent without a second write',async t=>{
 const r=fixture();t.after(()=>r.dispose());await r.auth.signIn('first@example.invalid','syntheticpass');await idle(r);
 r.preferences.setPrivacy(4);r.preferences.setFilter('all');r.loseNextWriteAcknowledgement();
 assert.equal(await r.preferences.save(),false);assert.equal(r.preferences.snapshot().stage,'uncertain');assert.equal(r.counts().writes,1);
 assert.equal(r.preferences.setPrivacy(2),false);assert.equal(await r.preferences.reload(),false);assert.equal(r.preferences.snapshot().stage,'uncertain');
 assert.equal(await r.preferences.retry(),true);assert.equal(r.counts().writes,1);assert.equal(r.preferences.snapshot().privacy,4);assert.equal(r.preferences.snapshot().revision,1);
});
test('account switching clears staging and loads only the selected subject through a fresh lease',async t=>{
 const r=fixture();t.after(()=>r.dispose());await r.auth.signIn('first@example.invalid','syntheticpass');await idle(r);
 r.preferences.setPrivacy(4);r.preferences.setFilter('all');await r.preferences.save();r.preferences.setPrivacy(2);
 const scope=r.preferences.snapshot().scopeKey;
 await r.auth.signIn('second@example.invalid','syntheticpass');await idle(r);
 assert.ok(r.preferences.snapshot().scopeKey>scope);assert.equal(r.preferences.snapshot().privacy,1);assert.equal(r.preferences.snapshot().filter,null);assert.equal(r.preferences.snapshot().dirty,false);
 r.preferences.setPrivacy(2);await r.preferences.save();
 await r.auth.signIn('first@example.invalid','syntheticpass');await idle(r);
 assert.equal(r.preferences.snapshot().privacy,4);assert.equal(r.preferences.snapshot().filter,'all');assert.equal(r.counts().writes,2);
});
