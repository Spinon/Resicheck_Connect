import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, open, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createPrivateAttachments } from '../src/private-attachments.ts';
import type { AttachmentPorts } from '../src/private-attachments.ts';
import { fixture, principal, now } from '../../access/tests/fixtures.ts';

const payload = Buffer.from('SYNTHETIC ORIGINAL BYTES ONLY\n');
const command = { companyId: 'a', conversationId: 'chat-a', clientUploadId: 'upload-1' };
const lookup = { companyId: 'a', attachmentId: 'server-1' };
const unavailable = { ok: false, code: 'UNAVAILABLE' };
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
function deferred() { let release!: () => void; const promise = new Promise<void>(r => { release = r; }); return { promise, release }; }

async function setup(t: TestContext, overrides: Partial<AttachmentPorts> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'connect-private-attachments-'));
  t.after(async () => {
    const target = resolve(root), parent = resolve(tmpdir()) + sep;
    assert.ok(target.startsWith(parent) && target.slice(parent.length).startsWith('connect-private-attachments-'));
    await rm(target, { recursive: true, force: true });
  });
  let authority = fixture(), clock = now, number = 0, reads = 0;
  // Real temporary disk integration. This test adapter is never a public/static server.
  const path = (key: string) => { assert.match(key, /^quarantine\/[A-Za-z0-9_-]{1,80}$/); return join(root, key.slice(11)); };
  const objects = {
    put: async (key: string, bytes: Uint8Array) => { await writeFile(path(key), bytes, { flag: 'wx' }); },
    read: async (key: string, maxBytes: number) => {
      reads++; const file = await open(path(key), 'r');
      try {
        const bytes = Buffer.alloc(maxBytes + 1); const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
        if (bytesRead > maxBytes) throw new Error('Private path must not escape');
        return bytes.subarray(0, bytesRead);
      } finally { await file.close(); }
    },
  };
  const ports: AttachmentPorts = { authority: () => authority, now: () => clock, objects,
    // Synthetic worker stub. NOT file validation, malware detection or PDF validation.
    inspect: async bytes => ({ accepted: true, sha256: sha256(bytes), byteLength: bytes.byteLength, mediaType: 'application/pdf' }),
    maxBytes: 1024, allowedMediaTypes: ['application/pdf'], idFactory: () => `server-${++number}`, ...overrides };
  const service = createPrivateAttachments(ports);
  return { service, objects, ports, root, reads: () => reads, expire: () => { clock = 2000; },
    revoke: (subject: string) => { authority = { ...authority, memberships: authority.memberships.map(m => m.userId === subject ? { ...m, state: 'revoked' } : m) }; },
    suspend: () => { authority = { ...authority, companies: authority.companies.map(c => ({ ...c, state: 'suspended' })) }; } };
}

test('original bytes survive real private disk, receipt omits internal paths, ready after inspection only', async t => {
  const h = await setup(t); const sent = await h.service.upload(principal('patient-a'), command, payload);
  assert.deepEqual(sent, { ok: true, value: { id: 'server-1', state: 'ready' } });
  for (const actor of ['patient-a', 'staff-a', 'staff-a2']) {
    const result = await h.service.download(principal(actor), lookup); assert.ok(result.ok);
    assert.equal(sha256(result.bytes), sha256(payload)); assert.deepEqual(Buffer.from(result.bytes), payload);
    assert.equal(result.headers['Cache-Control'], 'no-store');
    assert.equal(result.headers['Content-Disposition'], 'attachment');
    assert.equal(result.headers['Content-Type'], 'application/octet-stream');
    assert.equal(result.headers['X-Content-Type-Options'], 'nosniff');
  }
  assert.deepEqual(h.service.audit().map(e => e.state), ['quarantined', 'ready']);
  assert.ok(h.service.audit().every(e => e.actorId === 'patient-a' && e.companyId === 'a' && e.sha256 === sha256(payload)));
});

test('cross-company, other patient, manager, platform admin, pending/revoked and anonymous cannot read or upload', async t => {
  const h = await setup(t); await h.service.upload(principal('patient-a'), command, payload);
  for (const actor of ['staff-b', 'patient-other', 'patient-b', 'manager-a', 'pending', 'revoked', 'admin', null]) {
    const p = actor ? principal(actor, ['audit:read', 'users:metadata:read']) : null;
    assert.deepEqual(await h.service.download(p, lookup), unavailable);
    assert.deepEqual(await h.service.upload(p, { ...command, clientUploadId: 'outsider' }, payload), unavailable);
  }
  assert.equal(h.reads(), 0); assert.deepEqual(await readdir(h.root), ['server-1']);
  assert.deepEqual(await h.service.download(principal('patient-a'), { ...lookup, companyId: 'b' }), unavailable);
  assert.deepEqual(await h.service.download(principal('patient-a'), { ...lookup, attachmentId: 'missing' }), unavailable);
  assert.deepEqual(await h.service.upload(principal('patient-a'), { ...command, companyId: 'b' }, payload), unavailable);
});

test('retry is idempotent, conflicting bytes fail, revoked retry never reveals receipt', async t => {
  const h = await setup(t); const first = await h.service.upload(principal('patient-a'), command, payload);
  assert.deepEqual(await h.service.upload(principal('patient-a'), command, payload), first);
  assert.deepEqual(await h.service.upload(principal('patient-a'), command, Buffer.from('different')), { ok: false, code: 'CONFLICT' });
  assert.equal(h.service.audit().length, 2); assert.equal((await readdir(h.root)).length, 1);
  h.revoke('patient-a'); assert.deepEqual(await h.service.upload(principal('patient-a'), command, payload), unavailable);
  assert.deepEqual(await h.service.download(principal('patient-a'), lookup), unavailable);
});

test('quarantine is unreadable and parallel retry creates one object while inspection waits', async t => {
  const entered = deferred(), release = deferred();
  const h = await setup(t, { inspect: async b => { entered.release(); await release.promise;
    return { accepted: true, sha256: sha256(b), byteLength: b.byteLength, mediaType: 'application/pdf' }; } });
  const pending = h.service.upload(principal('patient-a'), command, payload); await entered.promise;
  assert.deepEqual(await h.service.download(principal('staff-a'), lookup), unavailable);
  assert.deepEqual(await h.service.upload(principal('patient-a'), command, payload), { ok: false, code: 'RETRY_LATER' });
  assert.equal((await readdir(h.root)).length, 1); assert.equal(h.reads(), 0);
  release.release(); assert.ok((await pending).ok);
});

test('revocation during inspection prevents publication', async t => {
  const entered = deferred(), release = deferred();
  const h = await setup(t, { inspect: async b => { entered.release(); await release.promise;
    return { accepted: true, sha256: sha256(b), byteLength: b.byteLength, mediaType: 'application/pdf' }; } });
  const pending = h.service.upload(principal('patient-a'), command, payload); await entered.promise;
  h.revoke('patient-a'); release.release(); assert.deepEqual(await pending, unavailable);
  assert.deepEqual(await h.service.download(principal('staff-a'), lookup), unavailable);
  assert.deepEqual(h.service.audit().map(e => e.state), ['quarantined', 'rejected']);
});

test('rejected, wrong digest/size/type and worker failure remain unreadable without internal errors', async t => {
  for (const inspect of [async () => ({ accepted: false as const }),
    async () => ({ accepted: true as const, sha256: 'wrong', byteLength: payload.length, mediaType: 'application/pdf' }),
    async () => ({ accepted: true as const, sha256: sha256(payload), byteLength: 1, mediaType: 'application/pdf' }),
    async () => ({ accepted: true as const, sha256: sha256(payload), byteLength: payload.length, mediaType: 'text/html' }),
    async () => { throw new Error('SECRET_PATH_SENTINEL'); }]) {
    const h = await setup(t, { inspect }); assert.deepEqual(await h.service.upload(principal('patient-a'), command, payload), unavailable);
    assert.deepEqual(await h.service.download(principal('patient-a'), lookup), unavailable);
    assert.deepEqual(await h.service.upload(principal('patient-a'), command, payload), unavailable);
    assert.equal(h.reads(), 0);
  }
});

test('invalid scope, injected authority/path/status, malformed IDs and oversized/empty bytes do not write', async t => {
  const h = await setup(t);
  for (const input of [null, { ...command, senderId: 'staff-a' }, { ...command, state: 'ready' },
    { ...command, objectKey: '../secret' }, { ...command, companyId: '../b' }, { ...command, clientUploadId: '' }]) {
    assert.deepEqual(await h.service.upload(principal('patient-a'), input, payload), { ok: false, code: 'INVALID_INPUT' });
  }
  for (const b of [Buffer.alloc(0), Buffer.alloc(1025)]) assert.deepEqual(await h.service.upload(principal('patient-a'), command, b), { ok: false, code: 'INVALID_INPUT' });
  assert.deepEqual(await readdir(h.root), []); assert.equal(h.service.audit().length, 0);
});

test('corrupted, oversized or missing disk object fails closed', async t => {
  const h = await setup(t); await h.service.upload(principal('patient-a'), command, payload);
  const target = join(h.root, 'server-1');
  for (const bytes of [Buffer.alloc(payload.length), Buffer.alloc(1025)]) {
    await writeFile(target, bytes); assert.deepEqual(await h.service.download(principal('staff-a'), lookup), unavailable);
  }
  await rm(target); assert.deepEqual(await h.service.download(principal('staff-a'), lookup), unavailable);
});

test('authority is rechecked after disk I/O and expiration/company suspension denies download', async t => {
  for (const change of ['revoke', 'expire', 'suspend'] as const) {
    const h = await setup(t); await h.service.upload(principal('patient-a'), command, payload);
    const read = h.ports.objects.read;
    h.ports.objects.read = async (key, limit) => { const bytes = await read(key, limit);
      if (change === 'revoke') h.revoke('staff-a'); else if (change === 'expire') h.expire(); else h.suspend(); return bytes; };
    assert.deepEqual(await h.service.download(principal('staff-a'), lookup), unavailable);
  }
});

test('local HTTP binary download preserves original and opaque errors, using fixture sessions only', async t => {
  const h = await setup(t); await h.service.upload(principal('patient-a'), command, payload);
  // This is a test transport, not login, deployable API, or JWT validation.
  const sessions = new Map([['synthetic-patient', principal('patient-a')], ['synthetic-staff', principal('staff-a')], ['synthetic-outsider', principal('staff-b')]]);
  const server = createServer(async (req, res) => {
    const actor = sessions.get((req.headers.authorization ?? '').replace(/^Bearer /, '')) ?? null;
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const result = await h.service.download(actor, { companyId: url.searchParams.get('companyId'), attachmentId: url.searchParams.get('attachmentId') });
    if (result.ok) { res.writeHead(200, result.headers); res.end(result.bytes); }
    else { res.writeHead(result.code === 'INVALID_INPUT' ? 400 : 404, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' }); res.end(JSON.stringify({ code: result.code })); }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const address = server.address(); assert.ok(address && typeof address === 'object');
    const get = (token: string, attachmentId = 'server-1') => fetch(`http://127.0.0.1:${address.port}/?companyId=a&attachmentId=${attachmentId}`, { headers: { Authorization: `Bearer ${token}`, 'X-Role': 'admin' } });
    const reply = await get('synthetic-staff'); assert.equal(reply.status, 200); assert.equal(reply.headers.get('cache-control'), 'no-store');
    assert.equal(sha256(new Uint8Array(await reply.arrayBuffer())), sha256(payload));
    for (const token of ['synthetic-outsider', 'unknown']) { const denied = await get(token); assert.equal(denied.status, 404); assert.deepEqual(await denied.json(), { code: 'UNAVAILABLE' }); }
    const missing = await get('synthetic-patient', 'missing'); assert.equal(missing.status, 404); assert.deepEqual(await missing.json(), { code: 'UNAVAILABLE' });
    h.revoke('staff-a'); const revoked = await get('synthetic-staff'); assert.equal(revoked.status, 404); assert.deepEqual(await revoked.json(), { code: 'UNAVAILABLE' });
  } finally { await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
});

test('storage and authority outages fail closed without exposing exceptions', async t => {
  const h = await setup(t); await h.service.upload(principal('patient-a'), command, payload);
  h.ports.objects.read = async () => { throw new Error('SECRET_PATH_SENTINEL'); };
  assert.deepEqual(await h.service.download(principal('staff-a'), lookup), unavailable);
  h.ports.objects.put = async () => { throw new Error('SECRET_PATH_SENTINEL'); };
  assert.deepEqual(await h.service.upload(principal('patient-a'), { ...command, clientUploadId: 'next' }, payload), unavailable);
  const noAuthority = await setup(t, { authority: () => { throw new Error('PRIVATE_DB_SENTINEL'); } });
  assert.deepEqual(await noAuthority.service.upload(principal('patient-a'), command, payload), unavailable);
  assert.deepEqual(await readdir(noAuthority.root), []);
});
