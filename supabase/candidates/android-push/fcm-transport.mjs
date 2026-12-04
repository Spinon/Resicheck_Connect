/** Server-side FCM HTTP v1 transport. The caller owns authorization, outbox and OAuth.
 * Recheck eligibility after obtaining OAuth, immediately before the POST. */
export function createFcmTransport({ projectId, androidPackage, getAccessToken, resolveToken, fetcher = fetch }) {
  if (typeof projectId !== 'string' || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)
    || typeof androidPackage !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(androidPackage)
    || typeof getAccessToken !== 'function' || typeof resolveToken !== 'function') {
    throw Error('Invalid push configuration');
  }
  const endpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  return async function send({ kind, id, installation }, signal, reserve) {
    if (!['enrollment', 'message'].includes(kind) || typeof id !== 'string' ||
      typeof installation !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(installation) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw Error('Invalid push event');
    }
    // Both dependencies are trusted server ports. Never accept a raw provider token
    // or a recipient address from the account that authored the chat message.
    const oauth = await getAccessToken(signal);
    if (typeof oauth !== 'string' || !oauth || /\s/.test(oauth)) throw Error('Provider authorization unavailable');
    const token = await resolveToken({ kind, id, installation }, signal);
    if (!token || signal?.aborted) return 'skipped';
    if (reserve && !await reserve({ kind, id, installation })) return 'skipped';
    const data = kind === 'enrollment' ? { enrollment_challenge: id } : { event_id: id };
    try {
      const response = await fetcher(endpoint, {
        method: 'POST', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + oauth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { token, data, android: {
          restricted_package_name: androidPackage,
          priority: kind === 'message' ? 'high' : 'normal', ttl: kind === 'message' ? '60s' : '300s'
        } } })
      });
      if (response.ok) {
        const receipt = await response.json();
        const prefix = 'projects/' + projectId + '/messages/';
        return typeof receipt?.name === 'string' && receipt.name.startsWith(prefix)
          && /^[^/\s]+$/.test(receipt.name.slice(prefix.length)) ? 'accepted' : 'unknown';
      }
      await response.body?.cancel().catch(() => {});
      return response.status >= 500 ? 'unknown' : 'rejected';
    } catch {
      // A connection failure after transmission cannot establish non-delivery.
      return 'unknown';
    }
  };
}
