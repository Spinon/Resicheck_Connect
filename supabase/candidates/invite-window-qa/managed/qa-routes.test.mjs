import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepareInviteQaBundle } from './qa-routes.mjs'

test('refuse unrelated bundles', () => {
  assert.throws(() => prepareInviteQaBundle(Buffer.from('unreviewed')))
})
test('only the two RPC names change, including their allowlists', {skip:!process.env.CONNECT_QA_JS}, () => {
  const source = readFileSync(process.env.CONNECT_QA_JS)
  const changed = Buffer.from(source)
  changed[0] ^= 1
  assert.throws(() => prepareInviteQaBundle(changed))
  const mapped = prepareInviteQaBundle(source)
  const copies = source.includes('connect.invite.review.v1') ? 5 : 4
  assert.throws(() => prepareInviteQaBundle(mapped))
  let restored = mapped.toString('utf8')
  for (const name of ['issue','accept']) {
    assert.equal(restored.split("'qa286_" + name + "'").length - 1, copies)
    assert.ok(!restored.includes(name + '_membership_secret_link_v1'))
    restored = restored.replaceAll("'qa286_" + name + "'", "'" + name + "_membership_secret_link_v1'")
  }
  assert.ok(source.equals(Buffer.from(restored)))
})
