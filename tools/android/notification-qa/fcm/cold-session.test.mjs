import assert from 'node:assert/strict';
import test from 'node:test';
import {createPersistentAuthProvider} from '../../../../packages/session/src/persistent-auth-provider.ts';

// Exercise the app's actual refresh/commit/forget code. The store models the
// native epoch contract only; neither Android Keystore nor GoTrue runs here.
const signal = new AbortController().signal;
const now = 10000;
const userId = '10000000-0000-4000-8000-000000000002';
function fixture() {
  let epoch = 0;
  let record = null;
  let sequence = 0;
  const store = {
    async claim() { return {epoch: ++epoch, record}; },
    async save(owner, next) {
      if (epoch !== owner) return false;
      record = next;
      return true;
    },
    async clear(owner) {
      if (epoch !== owner) return false;
      epoch++;
      record = null;
      return true;
    }
  };
  // The fake endpoint accepts only its latest synthetic refresh.
  const issue = () => ({
    userId, accessToken: 'synthetic.access.' + ++sequence,
    refreshToken: 'synthetic-refresh-' + sequence, expiresAt: now + 60000
  });
  function exchange(refresh) {
    if (refresh !== 'synthetic-refresh-' + sequence) throw {code: 'session_expired'};
    return issue();
  }
  function provider(refresh = exchange) {
    return createPersistentAuthProvider({
      store, now: () => now,
      base: {signIn: issue, refresh, revoke: async () => true, signUp() {}, dispose() {}}
    });
  }
  async function savedLogin() {
    const ui = provider();
    await ui.signIn({}, signal);
    return ui;
  }
  return {provider, savedLogin, hasRecord: () => record !== null, issue, exchange};
}

test('cold single owner restores the same account, coalesces two requests and commits rotation', async () => {
  const setup = fixture();
  (await setup.savedLogin()).dispose();
  let calls = 0;
  const cold = setup.provider(refresh => { calls++; return setup.exchange(refresh); });
  const [first, second] = await Promise.all([cold.restore(signal), cold.restore(signal)]);
  assert.equal(first.userId, userId);
  assert.ok(first === second);
  assert.equal(calls, 1);
  cold.dispose();
  const nextStart = setup.provider();
  assert.equal((await nextStart.restore(signal)).userId, userId);
  assert.equal(await nextStart.forget(signal), true);
  assert.equal(await setup.provider().restore(signal), null);
});

test('empty store suppresses refresh; revoked, expired and unavailable Auth return no session', async () => {
  const empty = fixture();
  let calls = 0;
  assert.equal(await empty.provider(() => { calls++; }).restore(signal), null);
  assert.equal(calls, 0);
  for (const code of ['session_not_found', 'session_expired', 'auth_unavailable']) {
    const setup = fixture();
    (await setup.savedLogin()).dispose();
    const cold = setup.provider(() => { throw {code}; });
    await assert.rejects(cold.restore(signal), error => error.code === code);
    cold.dispose();
  }
});

test('logout on the same owner invalidates an outstanding cold refresh', async () => {
  const setup = fixture();
  (await setup.savedLogin()).dispose();
  const started = Promise.withResolvers();
  const result = Promise.withResolvers();
  const cold = setup.provider(() => { started.resolve(); return result.promise; });
  const restoring = assert.rejects(cold.restore(signal), error => error.code === 'auth_unavailable');
  await started.promise;
  assert.equal(await cold.forget(signal), true);
  result.resolve(setup.issue());
  await restoring;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(setup.hasRecord(), false);
  assert.equal(await setup.provider().restore(signal), null);
});

test('a second independent claim fences the UI owner out of its local logout', async () => {
  const setup = fixture();
  const ui = await setup.savedLogin();
  const other = setup.provider();
  assert.ok(await other.restore(signal));
  assert.equal(await ui.forget(signal), false);
  assert.equal(setup.hasRecord(), true);
  assert.equal(await other.forget(signal), true);
  ui.dispose();
  other.dispose();
});
