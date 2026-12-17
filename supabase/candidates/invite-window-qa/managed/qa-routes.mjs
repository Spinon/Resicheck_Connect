// Test-only build step. Never intercept or rewrite the response from Supabase.
// Both command allowlists, the codec and the RPC transport must agree on the URL.
import { createHash } from 'node:crypto'
// 1ccce0921f33 also matches both names when classifying the server refusal.
// Pin source bytes and literal counts together. No alternative input on failure.
const reviewed = new Map([
  ['8d7fce7b765c929ee20f7e70c11aabdd9baddd3eb8f5804740d1996e66dff5fc', 4],
  ['8fde9d013df14b4f738b1a6ecdf1a088f78308ea8807fa16d1490b04c4cf158b', 5],
])
export function prepareInviteQaBundle(source) {
  const occurrences = Buffer.isBuffer(source) && reviewed.get(createHash('sha256').update(source).digest('hex'))
  if (!occurrences)
    throw Error('Unreviewed QA input')
  let js = source.toString('utf8')
  for (const action of ['issue', 'accept']) {
    const word = "'" + action + "_membership_secret_link_v1'"
    if (js.split(word).length - 1 !== occurrences || js.includes('qa286_' + action))
      throw Error('Unexpected RPC contract')
    js = js.replaceAll(word, "'qa286_" + action + "'")
  }
  return Buffer.from(js)
}
