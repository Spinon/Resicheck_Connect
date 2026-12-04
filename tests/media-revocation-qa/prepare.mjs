// Materializes only the image protocol in a new OS temporary directory.
// No production entry imports this fixture. All destinations are fixed loopback
// inside an isolated Docker network namespace; no endpoint override is accepted.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from '../../apps/mobile/node_modules/typescript/lib/typescript.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const api = 'http://127.0.0.1';
const hosted = 'https://ibdlvlwdzmsrbqadrudb.supabase.co';
const rules = new Map([
  ['packages/chat-client/src/image-contract.ts', [[hosted, api, 1]]],
  ['packages/chat/src/audio-jwt-verifier.ts', [[hosted, api, 1]]],
  ['packages/chat/src/image-private-storage.ts', [[hosted, api, 1]]],
  ['packages/chat/src/image-sql-executor.ts', [[hosted, api, 1]]],
  ['packages/chat/src/image-rpc-executor.ts', [[hosted, api, 2]]],
  ['packages/chat/src/image-edge-handler.ts', [['https://connect.resicheck.com.br', api, 1]]],
  ['packages/chat/src/image-s3-read.ts', [
    ["ref='ibdlvlwdzmsrbqadrudb',origin='https://'+ref+'.storage.supabase.co'",
     "ref='connect-media-revocation-qa',origin='http://127.0.0.1'", 1],
    ["host:ref+'.storage.supabase.co'", "host:'127.0.0.1'", 1],
  ]],
]);

export async function prepare() {
  const sources = new Map();
  async function collect(name) {
    if (sources.has(name)) return;
    assert.match(name, /^(packages\/(chat|chat-client)\/src\/[\w-]+\.ts|supabase\/runtime\/audio-node\/sigv4-get\.mjs)$/);
    let source = await fs.readFile(path.join(root, name), 'utf8');
    for (const [before, after, count] of rules.get(name) ?? []) {
      assert.equal(source.split(before).length - 1, count, 'Revisar configuração de QA em ' + name);
      source = source.replaceAll(before, after);
    }
    assert.doesNotMatch(source, /supabase\.co|resicheck\.com\.br|ibdlvlwdzmsrbqadrudb/i);
    sources.set(name, source);
    const ast = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
    assert.equal(ast.parseDiagnostics.length, 0, name);
    for (const node of ast.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
      if (node.importClause?.isTypeOnly || node.isTypeOnly || !node.moduleSpecifier) continue;
      const spec = node.moduleSpecifier.text;
      if (spec.startsWith('node:')) continue;
      assert.ok(spec.startsWith('.'), name);
      await collect(path.posix.join(path.posix.dirname(name), spec));
    }
  }
  await collect('packages/chat/src/image-edge-handler.ts');
  await collect('packages/chat-client/src/image-transfer.ts');
  for (const name of rules.keys()) assert.ok(sources.has(name), name);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'connect-media-revocation-qa-'));
  try {
    for (const [name, source] of sources) {
      const dest = path.join(dir, name);
      await fs.mkdir(path.dirname(dest), {recursive:true});
      await fs.writeFile(dest, source, {flag:'wx'});
    }
    return dir;
  } catch (error) {
    await fs.rm(dir, {recursive:true, force:true});
    throw error;
  }
}
