// APP-286. Test harness only. No browser, network or credentials at import time.
const project = 'https://ibdlvlwdzmsrbqadrudb.supabase.co'
const rpc = '/rest/v1/rpc/'
const routes = new Map([
  ['issue_membership_secret_link_v1', 'qa286_issue'],
  ['accept_membership_secret_link_v1', 'qa286_accept'],
])

export async function bindInviteQa(context) {
  // Bind only to isolated QA contexts. Never retry with v1 after rejection.
  await context.route(url => url.pathname.startsWith(rpc) &&
    routes.has(url.pathname.slice(rpc.length)), async route => {
    const request = route.request()
    const url = new URL(request.url())
    const target = routes.get(url.pathname.slice(rpc.length))
    if (!target || url.origin !== project || url.username || url.password ||
        url.search || url.hash || !['POST', 'OPTIONS'].includes(request.method())) {
      return route.abort('blockedbyclient')
    }
    return route.continue({ url: project + rpc + target })
  })
}
