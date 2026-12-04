// Forked only by the local integration test. The parent owns the disposable DB.
import {runPushDispatcher} from './recurring.mjs';
import {once} from 'node:events';

const port = Number(process.argv[2]);
if (!process.send || !Number.isInteger(port) || port < 1 || port > 65535) throw Error('Test peer required');
const shutdown = new AbortController();
process.on('disconnect', () => shutdown.abort());
await runPushDispatcher({
  projectId:'connect-offline-test', androidPackage:'com.resicheck.connect.test',
  signal:shutdown.signal, intervalMs:30, onError:() => { throw Error('Test worker failed'); },
  getAccessToken:async () => 'synthetic',
  async query(statement,values) {
    const reply = once(process,'message');
    process.send({statement,values});
    const [rows] = await reply;
    return {rows};
  },
  fetcher(url,options) {
    const endpoint = new URL(url);
    if (endpoint.origin !== 'https://fcm.googleapis.com') throw Error('Unexpected endpoint');
    return fetch('http://127.0.0.1:'+port+endpoint.pathname,options);
  }
});
