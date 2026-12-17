import {readFile} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';
import pg from 'pg';
import {runPushDispatcher} from '../recurring.mjs';
import {createFcmTransport} from '../fcm-transport.mjs';

async function readConfig(path) {
  const config = JSON.parse(await readFile(path, 'utf8'));
  // Validate FCM settings with the same checks used for the actual POST.
  createFcmTransport({...config, getAccessToken: async () => {}, resolveToken: async () => {}});
  const {dbHost, dbPort, dbName, dbCaFile, oauthTokenFile} = config;
  if (typeof dbHost !== 'string' || !/^[a-z0-9.-]+$/i.test(dbHost)
      || !Number.isInteger(dbPort) || dbPort < 1 || dbPort > 65535
      || typeof dbName !== 'string' || !/^[a-z0-9_]+$/i.test(dbName)
      || !isAbsolute(oauthTokenFile) || !isAbsolute(process.env.CREDENTIALS_DIRECTORY)
      || (dbCaFile !== undefined && !isAbsolute(dbCaFile))) throw Error('configuration');
  const password = (await readFile(join(process.env.CREDENTIALS_DIRECTORY, 'db-password'), 'utf8')).replace(/\r?\n$/, '');
  if (!password || /[\r\n\0]/.test(password)) throw Error('credential');
  const localTcp = dbHost === '127.0.0.1' && dbCaFile === undefined;
  const ssl = localTcp ? false : {rejectUnauthorized: true, ...(dbCaFile && {ca: await readFile(dbCaFile, 'utf8')})};
  return {projectId: config.projectId, androidPackage: config.androidPackage, oauthTokenFile,
    database: {host: dbHost, port: dbPort, database: dbName, user: 'connect_push_dispatcher',
      password, ssl, max: 1, connectionTimeoutMillis: 4000, statement_timeout: 4000, query_timeout: 5000,
      application_name: 'connect-android-push'}};
}

async function main() {
  const [mode, path, ...rest] = process.argv.slice(2);
  let config;
  try {
    if (!['--check','--run'].includes(mode) || !isAbsolute(path) || rest.length) throw Error('arguments');
    config = await readConfig(path);
  } catch {
    console.error('push_configuration_invalid');
    return 78;
  }
  if (mode === '--check') {
    console.log('push_configuration_valid');
    return 0;
  }
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  const pool = new pg.Pool(config.database);
  pool.on('error', () => console.error('push_connection_lost'));
  try {
    await runPushDispatcher({
      projectId: config.projectId, androidPackage: config.androidPackage,
      pendingOnly: true, signal: shutdown.signal, query: (sql, values) => pool.query(sql, values),
      onError: code => console.error(code),
      async getAccessToken(signal) {
        const token = JSON.parse(await readFile(config.oauthTokenFile, {encoding: 'utf8', signal}));
        // The dedicated issuer replaces the whole file atomically on renewal.
        if (token.projectId !== config.projectId || !Number.isSafeInteger(token.expiresAtMs)
            || token.expiresAtMs <= Date.now() + 30000 || typeof token.accessToken !== 'string'
            || !token.accessToken || /\s/.test(token.accessToken)) throw Error('authorization unavailable');
        return token.accessToken;
      }
    });
    return 0;
  } finally {
    await pool.end();
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
  }
}

try { process.exitCode = await main(); }
catch { console.error('push_service_failed'); process.exitCode = 1; }
