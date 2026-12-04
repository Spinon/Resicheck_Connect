import test from 'node:test';
import assert from 'node:assert/strict';
import { createFcmTransport } from './fcm-transport.mjs';

const event = { kind: 'message', id: '00aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', installation: '20000000-0000-4000-8000-000000000002' };
test('eligible destination gets only an opaque event; revocation skips HTTP', async () => {
  const calls = [];
  let allowed = true;
  const send = createFcmTransport({ projectId: 'connect-offline-test', androidPackage: 'com.resicheck.connect.test', getAccessToken: async () => 'fake',
    resolveToken: async () => allowed ? 'fixture' : null,
    fetcher: async (url, init) => { calls.push([url, JSON.parse(init.body)]); return Response.json({ name: 'projects/connect-offline-test/messages/fake' }); }
  });
  assert.equal(await send(event), 'accepted');
  assert.deepEqual(calls[0][1].message.data, { event_id: event.id });
  assert.equal(calls[0][0], 'https://fcm.googleapis.com/v1/projects/connect-offline-test/messages:send');
  allowed = false;
  assert.equal(await send(event), 'skipped');
  assert.equal(calls.length, 1);
});
test('enrollment has a distinct payload and ambiguous transmission is not retried', async () => {
  let attempts = 0;
  let payload;
  const send = createFcmTransport({projectId:'connect-offline-test', androidPackage: 'com.resicheck.connect.test', getAccessToken:async ()=>'fake',
    resolveToken:async ()=>'fixture', fetcher: async (_,init) => {
      attempts++;
      payload = JSON.parse(init.body).message.data;
      throw Error('Synthetic disconnect');
    }});
  assert.equal(await send({...event, kind:'enrollment'}), 'unknown');
  assert.equal(attempts, 1);
  assert.deepEqual(payload, {enrollment_challenge:event.id});
});

test('an incomplete or cross-project acknowledgment remains uncertain', async () => {
  for (const receipt of [{}, { name:'projects/another-project/messages/example' }]) {
    const send = createFcmTransport({
      projectId:'connect-offline-test', androidPackage:'com.resicheck.connect.test',
      getAccessToken:async ()=>'fake', resolveToken:async ()=>'fixture',
      fetcher:async ()=>Response.json(receipt)
    });
    assert.equal(await send(event), 'unknown');
  }
});

test('a missing installation cannot turn into a lookup of every recipient', async () => {
  let resolutions=0;
  const send=createFcmTransport({
    projectId:'connect-offline-test', androidPackage:'com.resicheck.connect.test',
    getAccessToken:async ()=>'fake', resolveToken:async ()=>{resolutions++;return null;}
  });
  await assert.rejects(send({...event,installation:null}),/Invalid push event/);
  assert.equal(resolutions,0);
});
