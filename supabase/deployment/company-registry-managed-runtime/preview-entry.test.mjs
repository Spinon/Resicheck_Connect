import test from 'node:test';
import assert from 'node:assert/strict';

test('official preview enables browser preflight but still requires a session', async t => {
  const previous = globalThis.Deno;
  t.after(() => {
    if (previous === undefined) delete globalThis.Deno;
    else globalThis.Deno = previous;
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected network'); });
  let key, handler;
  globalThis.Deno = {
    env: {get(name) {
      assert.equal(name, 'SUPABASE_PUBLISHABLE_KEYS');
      return JSON.stringify({default:key});
    }},
    serve(fn) { handler = fn; }
  };
  const origin = 'https://connect.resicheck.com.br';
  const request = (method, from=origin) => handler(new Request(
    'https://example.invalid/functions/v1/connect-company-registry-preview',
    {method, headers:{origin:from}}
  ));
  await import('./preview-entry.ts?no-config');
  assert.equal((await request('OPTIONS')).status, 503);
  key = 'sb_publishable_' + crypto.randomUUID();
  await import('./preview-entry.ts?configured');
  const ready = await request('OPTIONS');
  assert.equal(ready.status, 204);
  assert.equal(ready.headers.get('access-control-allow-origin'), origin);
  assert.equal((await request('OPTIONS','https://other.invalid')).status, 403);
  assert.equal((await request('POST')).status, 401);
  assert.equal(fetch.mock.callCount(), 0);
});
