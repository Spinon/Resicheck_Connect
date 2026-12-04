import assert from 'node:assert/strict';
import {createImageTransfer} from './packages/chat-client/src/image-transfer.ts';
import {IMAGE_ORIGIN, IMAGE_PATH} from './packages/chat-client/src/image-contract.ts';

assert.equal(IMAGE_ORIGIN, 'http://127.0.0.1');
const opts = {
  origin: IMAGE_ORIGIN, enabled:true, userId:'04000000-0000-4000-8000-000000000001',
  publishableKey:'sb_publishable_local_qa', timeoutMs:1000, token:()=>null, current:()=>true,
  fetch, digest:()=>{throw Error('Unexpected digest');},
  schedule:(fn,ms)=>{const t=setTimeout(fn,ms);return ()=>clearTimeout(t);},
};
assert.ok(createImageTransfer(opts));
assert.throws(()=>createImageTransfer({...opts,origin:'http://127.0.0.1:81'}));
const target = IMAGE_ORIGIN + IMAGE_PATH + 'read';
const preflight = origin => fetch(target,{method:'OPTIONS',headers:{Origin:origin,
  'Access-Control-Request-Method':'POST'},redirect:'error',signal:AbortSignal.timeout(1000)});
const until = Date.now() + 12000;
let response;
while (!response) {
  try { response=await preflight(IMAGE_ORIGIN); }
  catch(error) {
    if (Date.now() >= until) throw error;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
}
assert.equal(response.status,204);
assert.equal(response.headers.get('access-control-allow-origin'),IMAGE_ORIGIN);
assert.equal((await preflight('http://127.0.0.1:81')).status,401);
assert.equal((await fetch(target,{method:'POST',redirect:'error',signal:AbortSignal.timeout(1000)})).status,401);
console.log('Edge HTTP: local preflight 204; other origin 401; no session 401. No image transferred.');
