// Test-only build step. Never intercept or rewrite the response from Supabase.
// Both command allowlists, the codec and the RPC transport must agree on the URL.
import { createHash } from 'node:crypto'
const base = '8d7fce7b765c929ee20f7e70c11aabdd9baddd3eb8f5804740d1996e66dff5fc'
export function prepareInviteQaBundle(source) {
  if (!Buffer.isBuffer(source) || createHash('sha256').update(source).digest('hex') !== base)
    throw Error('Unreviewed QA input')
  let js = source.toString('utf8')
  for (const action of ['issue', 'accept']) {
    const word = "'" + action + "_membership_secret_link_v1'"
    if (js.split(word).length !== 5 || js.includes('qa286_' + action))
      throw Error('Unexpected RPC contract')
    js = js.replaceAll(word, "'qa286_" + action + "'")
  }
  return Buffer.from(js)
}
