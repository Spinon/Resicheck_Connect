import assert from 'node:assert/strict';
import {fork, spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import test from 'node:test';
import {startLocalPostgres} from '../../../tests/local-postgres-harness.mjs';

const entry = fileURLToPath(new URL('./entry.mjs', import.meta.url));
test('unit is opt-in and the deployed entry resumes a pending row after process replacement', async () => {
  const unit = await readFile(new URL('./connect-android-push.service', import.meta.url), 'utf8');
  for (const directive of [
    'ConditionPathExists=/etc/connect-android-push/ENABLED', 'User=connect-android-push',
    'Restart=on-failure', 'RestartPreventExitStatus=78', 'RuntimeMaxSec=infinity',
    'ExecStart=/usr/bin/node /opt/connect-android-push/service/entry.mjs --run /etc/connect-android-push/config.json'
  ]) assert.ok(unit.split(/\r?\n/).includes(directive), directive);
  assert.doesNotMatch(unit, /connect-(audio|image)/);
  const dir = await mkdtemp(join(tmpdir(), 'connect-push-service-'));
  const config = join(dir, 'config.json');
  const tokenPath = join(dir, 'token.json');
  const hook = join(dir, 'simulated-fcm.mjs');
  const env = Object.fromEntries(['SystemRoot','WINDIR','PATH','TEMP','TMP'].filter(k => process.env[k]).map(k => [k,process.env[k]]));
  env.CREDENTIALS_DIRECTORY = dir;
  function check() {
    return spawnSync(process.execPath, [entry, '--check', config], {env, encoding: 'utf8', timeout: 5000});
  }
  const db = await startLocalPostgres('push-service-restart');
  let child, exited;
  const posts = [];
  async function stop() {
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    if (exited) await exited;
    child = undefined;
  }
  function start() {
    child = fork(entry, ['--run', config], {env, silent: true, execArgv: ['--import', pathToFileURL(hook).href]});
    exited = once(child, 'exit');
    child.on('message', id => posts.push(id));
  }
  const app = 'com.resicheck.connect.test';
  const project = 'connect-offline-test';
  const first = randomUUID(), second = randomUUID(), installation = randomUUID();
  const insert = id => db.sql('queue', `insert into connect_push.outbox values ('message','${id}','${installation}','pending',now())`);
  async function accepted(id) {
    for (let i = 0; i < 30; i++) {
      if (child.exitCode !== null) throw Error('worker exited early');
      const r = await db.sql('state', `select state from connect_push.outbox where id='${id}'`);
      if (r.output.trim() === 'accepted') return;
      await sleep(100);
    }
    assert.fail('pending row was not accepted');
  }
  try {
    assert.equal(check().status, 78);
    const port = Number((await db.sql('port', 'show port')).output.trim());
    await db.sql('schema', `
      create role connect_push_dispatcher login;
      create schema connect_push;
      create table connect_push.outbox(kind text,id uuid,installation uuid,state text,queued_at timestamptz);
      create function connect_push.resolve_pending(text,uuid,uuid) returns table(registration_token text)
        language sql as $$select 'synthetic-installation'::text$$;
      grant usage on schema connect_push to connect_push_dispatcher;
      grant select, update(state) on connect_push.outbox to connect_push_dispatcher;
    `);
    const hba = join(db.run, 'data', 'pg_hba.conf');
    await writeFile(hba, 'host postgres connect_push_dispatcher 127.0.0.1/32 trust\n' + await readFile(hba, 'utf8'));
    await db.sql('reload', 'select pg_reload_conf()');
    await writeFile(config, JSON.stringify({dbHost:'127.0.0.1', dbPort:port, dbName:'postgres',
      projectId:project, androidPackage:app, oauthTokenFile:tokenPath}));
    await writeFile(join(dir, 'db-password'), 'fixture-only');
    await writeFile(tokenPath, JSON.stringify({projectId:project, expiresAtMs:Date.now()+120000, accessToken:'fixture-only'}));
    await writeFile(hook, `
      import assert from 'node:assert/strict';
      globalThis.fetch = async (url, options) => {
        assert.equal(url, 'https://fcm.googleapis.com/v1/projects/${project}/messages:send');
        const {message} = JSON.parse(options.body);
        assert.equal(message.token, 'synthetic-installation');
        assert.equal(message.android.restricted_package_name, '${app}');
        process.send(message.data.event_id);
        return Response.json({name:'projects/${project}/messages/test'});
      };`);
    assert.equal(check().status, 0);
    await insert(first);
    start();
    await accepted(first);
    await stop();
    await insert(second);
    start();
    await accepted(second);
    assert.deepEqual(posts, [first, second]);
  } finally {
    await stop();
    try { await db.stop(); } finally { await rm(dir, {recursive:true, force:true}); }
  }
});
