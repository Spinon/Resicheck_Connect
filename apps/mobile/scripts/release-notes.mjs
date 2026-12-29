import {readFileSync, writeFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';

// Explicit opt-in after delivery. Never scan the delivery directory for drafts.
const delivered = ['0.1.6', '0.1.5', '0.1.4', '0.1.3', '0.1.2', '0.1.1', '0.1.0', '0.0.43', '0.0.42', '0.0.41'];
const output = new URL('../src/release-notes.generated.ts', import.meta.url);

function readNotice(version) {
  const source = new URL('../../../docs/delivery/NOTAS-' + version + '.md', import.meta.url);
  const [title, bullets, availability, ...extra] = readFileSync(source, 'utf8')
    .trim().replaceAll('\r\n', '\n').split('\n\n');
  assert.equal(title, '# O que mudou no Connect ' + version);
  assert.equal(extra.length, 0);
  assert.ok(availability?.startsWith('A versão ' + version + ' ') && !availability.includes('\n'));
  const changes = bullets.split('\n').map(line => {
    assert.ok(line.startsWith('- ') && line.includes('. '), 'Use um benefício seguido da explicação.');
    const end = line.indexOf('. ') + 1;
    return {title: line.slice(2, end), description: line.slice(end + 1)};
  });
  return {version, changes, availability};
}

const text = '// Gerado por scripts/release-notes.mjs a partir de avisos publicados.\n' +
  'export const releaseNotes = ' + JSON.stringify(delivered.map(readNotice), null, 2) + ' as const;\n';
if (process.argv[2] === '--check') {
  assert.equal(readFileSync(output, 'utf8').replaceAll('\r\n', '\n'), text, 'Atualize as notas do Connect');
} else {
  writeFileSync(output, text);
}
