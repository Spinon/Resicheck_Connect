import test from 'node:test';import assert from 'node:assert/strict';
import {createInstallationPrivacyHandoff} from '../src/installation-privacy-handoff.ts';
import {createInstallationStartupController} from '../src/installation-startup-controller.ts';
test('bootstrap closes before constructing domain and has no overlapping active owner',()=>{
 const events:string[]=[];let active=0;
 const h=createInstallationPrivacyHandoff({createBootstrap:()=>{active++;events.push('boot');return{close(){active--;events.push('close');}};},createRuntime:()=>{assert.equal(active,0);events.push('domain');return{ok:true};}});
 assert.deepEqual(h.transfer('synthetic-public-id'),{ok:true});assert.deepEqual(events,['boot','close','domain']);assert.equal(h.currentBootstrap(),null);assert.throws(()=>h.transfer('other'));h.close();
});
test('factory failure after bootstrap retirement rearms a safe owner for explicit retry',()=>{
 let boots=0,active=0,attempts=0;
 const h=createInstallationPrivacyHandoff({createBootstrap:()=>{boots++;active++;return{close(){active--;}};},createRuntime:()=>{assert.equal(active,0);if(++attempts===1)throw Error('private factory detail');return{ok:true};}});
 assert.throws(()=>h.transfer('synthetic-public-id'),{message:'Application unavailable'});assert.equal(boots,2);assert.equal(active,1);assert.ok(h.currentBootstrap());
 assert.deepEqual(h.transfer('synthetic-public-id'),{ok:true});assert.equal(active,0);h.close();
});
test('closed handoff never rearms or constructs a domain',()=>{
 let boots=0,calls=0;const h=createInstallationPrivacyHandoff({createBootstrap:()=>{boots++;return{close(){}};},createRuntime:()=>{calls++;return{};}});h.close();assert.throws(()=>h.transfer('unused'));assert.equal(boots,1);assert.equal(calls,0);
});
test('startup controller exposes unavailable after domain factory failure and explicit retry uses a new safe transfer',async()=>{
 let boots=0,active=0,calls=0;
 const h=createInstallationPrivacyHandoff({createBootstrap:()=>{boots++;active++;return{close(){active--;}};},createRuntime:()=>{assert.equal(active,0);if(++calls===1)throw Error('private detail');return{ok:true};}});
 const controller=createInstallationStartupController({projectRef:'abcdefghijklmnopqrst',createIdentity:()=>({read:async()=>({status:'ready' as const,installationId:'12345678-1234-4123-8123-123456789abc'}),close(){}}),createRuntime:id=>h.transfer(id),disposeRuntime(){}});
 for(let i=0;i<20&&controller.snapshot().stage!=='unavailable';i++)await new Promise(resolve=>setImmediate(resolve));
 assert.equal(controller.snapshot().stage,'unavailable');assert.equal(controller.snapshot().canRetry,true);assert.equal(boots,2);assert.equal(active,1);assert.ok(h.currentBootstrap());
 assert.equal(await controller.retry(),true);assert.equal(controller.snapshot().stage,'ready');assert.equal(active,0);assert.equal(h.currentBootstrap(),null);controller.close();h.close();
});
