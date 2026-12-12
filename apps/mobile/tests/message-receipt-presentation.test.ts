import assert from 'node:assert/strict';
import test from 'node:test';
import {receiptLabel, selectedReceipt} from '../src/message-receipt-presentation.ts';

const acceptedAt = new Date(2026, 11, 12, 9, 25).getTime();
const message = {id:'a', senderId:'author', senderRole:'patient' as const, acceptedAt};
const read = {
  messageId:message.id, receivedAt:acceptedAt+60000, visualizedAt:acceptedAt+120000,
  state:'read' as const,
};

test('own receipt shows local times and explains company reading only to the customer', () => {
  const result = selectedReceipt(['a'], [message], 'author', [read]);
  assert.deepEqual(result?.rows, [
    {label:'Enviada', time:'12/12/2026 às 09:25'},
    {label:'Entregue', time:'12/12/2026 às 09:26'},
    {label:'Lida', time:'12/12/2026 às 09:27'},
  ]);
  assert.match(result?.note ?? '', /primeira leitura.*funcionário autorizado.*pela empresa/);
  const staff = selectedReceipt(['a'], [{...message,senderRole:'staff'}], 'author', [read]);
  assert.deepEqual(staff?.rows, result?.rows);
  assert.equal(staff?.note, undefined);
});

test('server acceptance and delivery do not infer later times or reading', () => {
  assert.deepEqual([receiptLabel('server'),receiptLabel('delivered'),receiptLabel('read')],
    ['Enviada','Entregue','Lida']);
  const server = {...read, state:'server' as const, receivedAt:null, visualizedAt:null};
  const delivery = {...read, state:'delivered' as const, visualizedAt:null};
  for (const status of [server,delivery]) {
    const result = selectedReceipt(['a'], [message], 'author', [status]);
    assert.ok(result);
    assert.equal(result.rows[1].time, status === server ? undefined : '12/12/2026 às 09:26');
    assert.equal(result.rows[2].time, undefined);
  }
});

test('details disappear on deselection, multiple selection, removal, stale history or another author', () => {
  for (const ids of [[],['a','b'],['b']]) {
    assert.equal(selectedReceipt(ids, [message], 'author', [read]), null);
  }
  for (const removedScope of ['self','all'] as const) {
    assert.equal(selectedReceipt(['a'], [{...message,removedScope}], 'author', [read]), null);
  }
  assert.equal(selectedReceipt(['a'], [], 'author', [read]), null);
  assert.equal(selectedReceipt(['a'], [message], 'author', [{...read,messageId:'b'}]), null);
  assert.equal(selectedReceipt(['a'], [message], 'author'), null);
  assert.equal(selectedReceipt(['a'], [message], 'other', [read]), null);
  assert.equal(selectedReceipt(['a'], [message], undefined, [read]), null);
});
