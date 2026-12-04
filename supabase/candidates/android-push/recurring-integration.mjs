import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

// Reuses the registered users, loopback HTTP recorder and disposable PostgreSQL of checkDispatch.
export async function checkRecurring(db, port, calls) {
  const initialCalls = calls.length;
  const user = '10000000-0000-4000-8000-000000000003';
  const session = '20000000-0000-4000-8000-000000000003';
  const sessionContext = (userId, sessionId) => `begin; set local role authenticated;
    select set_config('request.jwt.claims',json_build_object('sub','${userId}','session_id','${sessionId}',
      'role','authenticated','exp',extract(epoch from now())::bigint+1800)::text,true);`;
  const prefix = sessionContext(user, session);
  const sender = sessionContext('10000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000005');
  await db.sql('queue-install',await readFile(new URL('outbox.sql',import.meta.url),'utf8'));
  await db.sql('queue-register',prefix+"select public.request_connect_android_push('synthetic-recurring-token-041',false); commit;");
  const value = async sql => (await db.sql('queue-inspect',sql)).output.trim();
  const challenge = await value("select id from connect_push.outbox where kind='enrollment'");
  const expected = [];
  const workers = new Map();
  let crashOnReceipt = false;
  let fixtureError;
  let competingEvent;
  const contenders = new Set();
  let releaseContenders;
  const barrier = new Promise(resolve => { releaseContenders = resolve; });
  function withinDeadline(promise, reason) {
    return Promise.race([promise, sleep(10000, undefined, {ref:false}).then(() => {
      throw fixtureError ?? Error(reason);
    })]);
  }
  function start() {
    const child = fork(new URL('recurring-test-worker.mjs',import.meta.url),[String(port)],{stdio:['ignore','ignore','inherit','ipc']});
    workers.set(child,once(child,'exit'));
    child.on('message',async ({statement,values}) => {
      try {
        if (crashOnReceipt && values[3] === 'accepted' && values[0] === 'message') {
          crashOnReceipt = false;
          child.kill(); // Provider already acknowledged. Do not commit this receipt.
          return;
        }
        if (statement.startsWith("update connect_push.outbox set state='unknown'") && values[1] === competingEvent) {
          contenders.add(child);
          if (contenders.size === 2) releaseContenders();
          await withinDeadline(barrier, 'Two consumers must reach the same reservation');
        }
        for (const item of values) assert.match(item,/^[a-z0-9-]+$/);
        const args = values.length ? '('+values.map(v=>"'"+v+"'").join(',')+')' : '';
        const raw = await value('prepare job as '+statement+'; execute job'+args+';');
        const rows = !raw ? [] : raw.split(/\r?\n/).map(line => {
          if (statement.startsWith('select kind')) {
            const [kind,id,installation]=line.split('|');
            return {kind,id,installation};
          }
          if (statement.startsWith('select registration_token')) return {registration_token:line};
          return {id:line};
        });
        if (child.connected && !child.killed) child.send(rows);
      } catch (error) { fixtureError=error; child.kill(); }
    });
    return child;
  }
  async function waitState(id,state) {
    const end=Date.now()+10000;
    for (;;) {
      if (fixtureError) throw fixtureError;
      if (await value(`select state from connect_push.outbox where id='${id}'`)===state) return;
      assert.ok(Date.now()<end,'Missing '+state);
      await sleep(30);
    }
  }
  async function send(clientId,commit=true) {
    const sql=`select (public.send_text('30000000-0000-4000-8000-000000000002',
      '40000000-0000-4000-8000-000000000003','${clientId}','Teste')).id;`;
    const id=(await value(sender+sql+(commit?'commit;':'rollback;'))).split(/\r?\n/).at(-1);
    assert.match(id,/^[a-f0-9-]{36}$/);
    return id;
  }
  async function stop(child) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await workers.get(child);
    workers.delete(child);
  }
  try {
    const first=start();
    await waitState(challenge,'accepted');
    expected.push({enrollment_challenge:challenge});
    await db.sql('queue-confirm',prefix+`select public.confirm_connect_android_push('${challenge}'); commit;`);
    const rolledBack=await send('rolled-back',false);
    assert.equal(await value(`select count(*) from connect_push.outbox where id='${rolledBack}'`),'0');
    const a=await send('first');
    await waitState(a,'accepted');
    expected.push({event_id:a});
    await stop(first);
    assert.equal(await send('first'),a);
    const b=await send('during-stop');
    await waitState(b,'pending');
    competingEvent = b;
    const second=start();
    const concurrent=start();
    await waitState(b,'accepted');
    assert.equal(contenders.size, 2);
    expected.push({event_id:b});
    await stop(concurrent);
    crashOnReceipt=true;
    const c=await send('lost-receipt');
    await withinDeadline(workers.get(second), 'Worker did not stop at the receipt');
    await waitState(c,'unknown');
    expected.push({event_id:c});
    const resumed = start();
    const d=await send('after-crash');
    await waitState(d,'accepted');
    await waitState(c,'unknown');
    expected.push({event_id:d});
    await stop(resumed);
    const withdrawn = await send('revoked-before-restart');
    await waitState(withdrawn,'pending');
    await db.sql('queue-withdraw', `update public.memberships set state='revoked'
      where company_id='30000000-0000-4000-8000-000000000002' and user_id='${user}' and role='patient';`);
    start();
    await waitState(withdrawn,'skipped');
    assert.deepEqual(calls.slice(initialCalls).map(x=>x.body.message.data),expected);
    assert.equal(await value("select count(*) from connect_push.outbox where state='pending'"),'0');
    console.log('PASS: recurring dispatch: 1 challenge, 4 distinct messages, 5 POSTs; rollback 0; offline backlog resumed; concurrent consumers; killed after HTTP ACK, unknown not replayed; revoked during downtime: 0 POSTs');
  } finally {
    for (const child of workers.keys()) await stop(child);
  }
}
