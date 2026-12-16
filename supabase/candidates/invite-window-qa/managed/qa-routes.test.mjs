import test from 'node:test'
import assert from 'node:assert/strict'
import {bindInviteQa} from './qa-routes.mjs'

const base = 'https://ibdlvlwdzmsrbqadrudb.supabase.co/rest/v1/rpc/'
const issue = base + 'issue_membership_secret_link_v1'
const accept = base + 'accept_membership_secret_link_v1'

async function simulate(path, method = 'POST') {
  let calls = []
  await bindInviteQa({route: async (matches, dispatch) => {
    if (!matches(new URL(path))) return
    await dispatch({
      request: () => ({url: () => path, method: () => method}),
      abort: () => calls.push('blocked'),
      continue: overrides => calls.push(overrides),
    })
  }})
  return calls
}

test('only QA RPC URL changes, exactly once', async () => {
  for (const method of ['POST', 'OPTIONS']) {
    assert.deepEqual(await simulate(issue, method), [{url: base+'qa286_issue'}])
    assert.deepEqual(await simulate(accept, method), [{url: base+'qa286_accept'}])
  }
})
test('reject another target, query or unexpected method', async () => {
  for (const url of [issue+'?other=1', accept.replace('https:', 'http:'),
    issue.replace('ibdlvlwdzmsrbqadrudb', 'other')]) {
    assert.deepEqual(await simulate(url), ['blocked'])
  }
  assert.deepEqual(await simulate(accept, 'GET'), ['blocked'])
})
test('no global mapping for administration, Auth or other calls', async () => {
  for (const path of ['revoke_membership_secret_link_v1','list_membership_secret_links_v1',
    'qa286_issue','qa286_accept','register_profile','../../auth/v1/logout']) {
    assert.deepEqual(await simulate(base+path), [])
  }
})
