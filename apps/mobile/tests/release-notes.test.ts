import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {releaseNotes} from '../src/release-notes.generated.ts';
import {activeConnectedTab} from '../src/connected-tabs.ts';
import {createConnectedNavigation} from '../src/connected-navigation.ts';

test('only the approved public notices are included, word for word', () => {
  assert.deepEqual(releaseNotes.map(note => note.version), ['0.1.6', '0.1.5', '0.1.4', '0.1.3', '0.1.2', '0.1.1', '0.1.0', '0.0.43', '0.0.42', '0.0.41']);
  for (const {version, changes, availability} of releaseNotes) {
    const path = new URL('../../../docs/delivery/NOTAS-' + version + '.md', import.meta.url);
    const text = ['# O que mudou no Connect ' + version,
      changes.map(change => '- ' + change.title + ' ' + change.description).join('\n'),
      availability].join('\n\n');
    assert.equal(text, readFileSync(path,'utf8').trim().replaceAll('\r\n','\n'));
  }
});

test('changes belongs to the account and Back returns to it without a company', () => {
  let lease:object|null = {};
  const nav = createConnectedNavigation({
    currentLease: () => lease,
    snapshot: () => ({status:lease ? 'authenticated' : 'signed-out'}),
    subscribe: () => () => {},
  });
  const route = nav.bind();
  assert.ok(route.company('company','40000000-0000-4000-8000-000000000001'));
  assert.ok(route.go('settings'));
  assert.ok(route.go('changes'));
  assert.equal(activeConnectedTab(nav.snapshot().screen),'settings');
  assert.equal(nav.snapshot().companyId,null);
  assert.ok(route.back());
  assert.equal(nav.snapshot().screen,'settings');
  assert.ok(route.go('changes'));
  lease = null;
  assert.equal(route.back(),false);
  assert.equal(nav.snapshot().screen,'companies');
  nav.dispose();
});
