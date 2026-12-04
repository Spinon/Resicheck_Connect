import {setTimeout as sleep} from 'node:timers/promises';
import {createFcmDispatcher} from './dispatch.mjs';

// query must run each statement in its own committed transaction. Never span the POST.
export async function runPushDispatcher({query, signal, intervalMs = 1000, attemptTimeoutMs = 15000, onError, ...transport}) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1
      || !Number.isSafeInteger(attemptTimeoutMs) || attemptTimeoutMs < 1 || attemptTimeoutMs > 2147483647
      || !signal || typeof onError !== 'function')
    throw Error('Invalid worker configuration');
  const next = 'select kind,id,installation from connect_push.outbox where state=\'pending\' order by queued_at,kind,id,installation limit 1';
  const key = 'kind=$1 and id=$2::uuid and installation=$3::uuid';
  const reserve = async ({kind,id,installation}) => {
    // Anything after this commit may have reached FCM, including process death.
    const result = await query(`update connect_push.outbox set state='unknown' where ${key} and state='pending' returning id`,
      [kind,id,installation]);
    return result.rows.length === 1;
  };
  const send = createFcmDispatcher({query,...transport});
  while (!signal.aborted) {
    try {
      const {rows:[event]} = await query(next,[]);
      if (event) {
        const attempt = AbortSignal.any([signal, AbortSignal.timeout(attemptTimeoutMs)]);
        const result = await send(event,attempt,reserve);
        if (result === 'skipped' && attempt.aborted) throw Error('Dispatch interrupted before transmission');
        if (result === 'accepted' || result === 'rejected' || result === 'skipped') {
          const previous = result === 'skipped' ? 'pending' : 'unknown';
          await query(`update connect_push.outbox set state=$4 where ${key} and state=$5`,
            [event.kind,event.id,event.installation,result,previous]);
        }
        continue;
      }
    } catch {
      // Errors before reservation leave the item pending. After reservation it stays unknown.
      onError('push_dispatch_unavailable');
    }
    try { await sleep(intervalMs,undefined,{signal}); }
    catch (error) { if (!signal.aborted) throw error; }
  }
}
