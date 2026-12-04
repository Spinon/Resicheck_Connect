import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startLocalPostgres } from '../../tests/local-postgres-harness.mjs';
const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const cluster = await startLocalPostgres('chat-dual-role');
try {
  await cluster.sql('auth', await read('../../tests/postgres-auth-fixture.sql'));
  await cluster.sql('foundation', await read('../../migrations/20261106200713_connect_foundation.sql'));
  const install = await read('./install.sql');
  await cluster.sql('unexpected-catalog', install, 'Unexpected can_chat contract');
  // Model only the moderation decision. The actual conversation and message RLS
  // policies, account checks, membership lookups and SQL roles come from foundation.
  await cluster.sql('moderated-catalog', `
    create schema moderation;
    create function moderation.chat_allowed(uuid) returns boolean language sql stable as
      $$ select current_setting('fixture.allow_chat',true) is distinct from 'off' $$;
create or replace function private.can_chat(p_company uuid,p_patient uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select moderation.chat_allowed(p_company) and
    (private.has_role(p_company,'staff') or (auth.uid()=p_patient and private.has_role(p_company,'patient')))
$$;`);
  await cluster.sql('install', install.replaceAll('\r\n','\n'));
  const seed = await read('../../tests/rls_cases.sql');
  const marker = '-- Check privileges/structure';
  assert.equal(seed.split(marker).length,2);
  await cluster.sql('access', seed.split(marker)[0] + await read('./rls-test.sql'));
  console.log('PASS: RLS for conversation/messages, other client, other company, other staff, moderation denial and catalog mismatch');
} finally {
  await cluster.stop();
}
