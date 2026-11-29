import assert from 'node:assert/strict';
import test from 'node:test';
import type { HistoryMessage } from '../../../packages/chat-client/src/text-history.ts';
import { createLoadedMessageSearch } from '../src/loaded-message-search.ts';

function message(id: string, text: string, kind: HistoryMessage['kind'] = 'text'): HistoryMessage {
  return { id, text, kind, companyId: 'company', conversationId: 'chat', senderId: 'sender',
    senderRole: 'staff', sequence: Number(id), acceptedAt: 0, important: false };
}

test('navigating matches reads the text once per search and keeps the surrounding excerpt', () => {
  let textReads = 0;
  const rows = ['Café cedo', 'café', 'chegando', 'CAFÉ à tarde', 'em casa', 'depois', 'cafe final']
    .map((text, i) => ({
      ...message(String(i), text, i === 1 ? 'audio' : 'text'),
      get text() { textReads++; return text; },
    }));
  const search = createLoadedMessageSearch(rows, ' cafe ');
  assert.deepEqual(search.matches.map(row => row.id), ['0', '3', '6']);
  assert.equal(textReads, 6);
  const middle = search.context('3')!;
  assert.deepEqual(middle.messages.map(row => row.id), ['1', '2', '3', '4', '5']);
  assert.equal(middle.matchIndex, 1);
  assert.equal(middle.resultCount, 3);
  assert.equal(search.context(middle.previousId!)?.hasBefore, false);
  assert.equal(search.context(middle.nextId!)?.hasAfter, false);
  assert.equal(search.context('1'), null);
  assert.equal(textReads, 6);
});

test('a new authorized window or query excludes results from the previous search', () => {
  const first = message('0', 'café');
  const second = message('1', 'café depois');
  assert.equal(createLoadedMessageSearch([first, second], 'café').context('1')?.previousId, '0');
  const afterRemoval = createLoadedMessageSearch([second], 'café');
  assert.equal(afterRemoval.context('0'), null);
  assert.deepEqual(afterRemoval.context('1')?.messages, [second]);
  assert.equal(createLoadedMessageSearch([second], 'outro').context('1'), null);
  assert.equal(createLoadedMessageSearch([], 'café').context('1'), null);
});
