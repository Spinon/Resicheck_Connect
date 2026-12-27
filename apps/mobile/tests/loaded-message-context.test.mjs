import test from 'node:test';import assert from 'node:assert/strict';import {loadedMessageContext} from '../src/loaded-message-search.ts';
test('context keeps authorized chronological neighbors and match navigation; trimmed/replaced/nonmatching results cannot open',()=>{
 const rows=Array.from({length:9},(_,i)=>({id:String(i),kind:i===5?'audio':'text',text:i===2||i===6?'Confirmação sintética':'Outro '+i,senderRole:'staff',sequence:i+1}));
 const first=loadedMessageContext(rows,'confirmacao','2');assert.deepEqual(first.messages,rows.slice(0,5));assert.equal(first.previousId,null);assert.equal(first.nextId,'6');assert.equal(first.resultCount,2);assert.equal(first.hasBefore,false);assert.equal(first.hasAfter,true);
 const next=loadedMessageContext(rows,'Confirmação','6');assert.deepEqual(next.messages,rows.slice(4,9));assert.equal(next.previousId,'2');assert.equal(next.nextId,null);assert.equal(next.matchIndex,1);assert.equal(next.hasBefore,true);assert.equal(next.hasAfter,false);
 assert.equal(loadedMessageContext(rows,'outro','2'),null);assert.equal(loadedMessageContext(rows.slice(4),'confirmacao','2'),null);assert.equal(loadedMessageContext([{...rows[2],id:'other'}],'confirmacao','2'),null);assert.equal(loadedMessageContext(rows,'x'.repeat(81),'2'),null);assert.equal(loadedMessageContext(rows,'outro','5'),null);assert.equal(rows.length,9);
});
