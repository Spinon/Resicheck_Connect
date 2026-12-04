import {checkRecurring} from './recurring-integration.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createFcmDispatcher } from './dispatch.mjs';

// Disposable PostgreSQL and a loopback HTTP peer. The peer only records fixture data.
export async function checkDispatch(db, seed) {
  const installation = '20000000-0000-4000-8000-000000000002';
  const otherInstallation = '20000000-0000-4000-8000-000000000003';
  const message = '50000000-0000-4000-8000-000000000001';
  const syntheticToken = 'synthetic-registration-token-001';
  await db.sql('seed-dispatch', seed + `
    select pg_temp.actor(2);
    set local role authenticated;
    select public.request_connect_android_push('${syntheticToken}',false);
    reset role;
    commit;`);
  const challenge = (await db.sql('qa-challenge',
    'select challenge from connect_push.enrollments')).output.trim();
  const calls = [];
  const projectId = 'connect-offline-test', androidPackage = 'com.resicheck.connect.test';
  const peer = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ path: req.url, method: req.method, body: JSON.parse(body) });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ name: 'projects/' + projectId + '/messages/fixture' }));
  });
  await new Promise(resolve => peer.listen(0, '127.0.0.1', resolve));
  let revokeDuringAuthorization = false;
  try {
    const send = createFcmDispatcher({ projectId, androidPackage,
      async getAccessToken() {
        if (revokeDuringAuthorization) {
          await db.sql('end-device-session',`delete from auth.sessions where id='${installation}'`);
        }
        return 'synthetic';
      },
      async query(statement, values) {
        // Exercise the SQL signature using PREPARE; this shell-only harness receives
        // exclusively the locally seeded UUIDs and never accepts arbitrary values.
        for (const v of values) assert.match(v, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
        const answer = await db.sql('resolve-device',
          `prepare resolve(uuid,uuid) as ${statement}; execute resolve('${values[0]}','${values[1]}');`);
        const token = answer.output.trim();
        return { rows: token ? [{ registration_token: token }] : [] };
      },
      fetcher(url, options) {
        const target = new URL(url);
        assert.equal(target.origin, 'https://fcm.googleapis.com');
        return fetch('http://127.0.0.1:' + peer.address().port + target.pathname, options);
      }
    });
    const enrollment = { kind:'enrollment', id:challenge, installation };
    const event = { kind:'message', id:message, installation };
    assert.equal(await send({ ...enrollment, installation:otherInstallation }), 'skipped');
    assert.equal(await send(event), 'skipped');
    assert.equal(await send(enrollment), 'accepted');
    await db.sql('confirm-device',`begin; set local role authenticated;
      select set_config('request.jwt.claims',json_build_object(
        'sub','10000000-0000-4000-8000-000000000002','role','authenticated',
        'session_id','${installation}','exp',extract(epoch from now())::bigint+300)::text,true);
      select public.confirm_connect_android_push('${challenge}'); commit;`);
    assert.equal(await send(enrollment), 'skipped');
    assert.equal(await send({ ...event, installation:otherInstallation }), 'skipped');
    assert.equal(await send(event), 'accepted');
    revokeDuringAuthorization = true;
    assert.equal(await send(event), 'skipped');
    assert.equal(calls.length, 2);
    assert.deepEqual(calls.map(c=>c.body.message.data), [{enrollment_challenge:challenge},{event_id:message}]);
    for (const call of calls) {
      assert.equal(call.path, '/v1/projects/connect-offline-test/messages:send');
      assert.equal(call.method, 'POST');
      assert.equal(call.body.message.android.restricted_package_name, androidPackage);
      assert.equal(call.body.message.token, syntheticToken);
    }
    await checkRecurring(db, peer.address().port, calls);
  } finally {
    await new Promise(resolve=>peer.close(resolve));
  }
}
