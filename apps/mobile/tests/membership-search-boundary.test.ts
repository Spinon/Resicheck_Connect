import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivacyAccessRecentRuntime} from '../src/privacy-access-recent-runtime.ts';
import {journeyFixture as F} from '../previews/synthetic-membership-backend.ts';
async function until(predicate:()=>boolean){for(let i=0;i<600;i++){if(predicate())return;await new Promise(r=>setTimeout(r,2));}throw Error('Synthetic boundary did not reach expected state');}
test('held public search preserves the validated team boundary; owned cancel clears it without waiting for the held port',async()=>{
 let epoch=0,covered=true,n=4000;
 const native={cover:async()=>({epoch:++epoch,covered:covered=true}),getState:async()=>({epoch,covered}),invalidate:async(value:number)=>{if(value!==epoch)return false;epoch++;covered=true;return true;},release:async(value:number)=>{if(value!==epoch||runtime.snapshot().readyEpoch!==value)return false;covered=false;return true;}};
 const runtime=createPrivacyAccessRecentRuntime({native,foreground:{current:()=>true,subscribe:()=>()=>{}},createId:()=> '90000000-0000-4000-8000-'+String(++n).padStart(12,'0'),json:(v,status=200)=>status===204?new Response(null,{status}):Response.json(v,{status})});
 const app=runtime.app,visible=()=>runtime.binding.snapshot().stage==='visible'&&runtime.snapshot().readyEpoch===runtime.binding.snapshot().epoch;
 try{
  assert(await app.auth.signIn('first@example.invalid','syntheticpass'));await until(()=>!app.registration.snapshot().busy&&!app.members.snapshot().busy);
  if(app.registration.snapshot().profile?.kind==='not_started')await app.registration.bind().onProfile({name:'Pessoa fictícia A',cpf:'01234567890'},new AbortController().signal);
  assert(await app.approveProfileFixture());await until(()=>app.members.snapshot().stage==='ready'&&!app.members.snapshot().busy);await until(visible);
  assert(await app.members.loadTeam(F.company));await until(visible);assert.equal(app.members.snapshot().managedCompany,F.company);
  const beforeEpoch=epoch,beforeCalls=app.backend.counts().calls,writes=app.backend.counts().writes;
  app.backend.holdNextRead();const pending=app.members.search('Aurora');
  await until(()=>app.backend.counts().calls>beforeCalls&&app.members.snapshot().busy);
  assert.equal(app.members.snapshot().managedCompany,F.company);assert.equal(app.members.snapshot().searchState,'loading');assert.equal(runtime.snapshot().readyEpoch,beforeEpoch);assert.equal(covered,false);assert(visible());
  const cancel=app.members.bindSearchCancellation(app.members.snapshot());assert(cancel);assert(cancel.cancel());
  assert.equal(app.members.snapshot().managedCompany,null);assert.equal(app.members.snapshot().busy,false);assert.equal(app.members.snapshot().searchState,'idle');assert.equal(await pending,false);
  // Native preparation can now use the cleared, settled projection while the
  // deliberately uncooperative fixture port is still held. Never bypass it.
  await until(visible);assert(epoch>beforeEpoch);assert.equal(covered,false);
  app.backend.release();await new Promise(r=>setTimeout(r,20));assert.equal(app.members.snapshot().results.length,0);assert.equal(app.members.snapshot().searchState,'idle');assert.equal(app.backend.counts().writes,writes);
 }finally{runtime.dispose();}
});
