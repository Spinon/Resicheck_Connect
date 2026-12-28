import test from 'node:test';
import assert from 'node:assert/strict';
import {recordingBlocksNavigation} from '../src/scoped-recording-host.ts';
test('manual navigation waits for any owned recording or upload review, but not an unavailable/stale media scope',()=>{
 assert.equal(recordingBlocksNavigation(null),false);
 assert.equal(recordingBlocksNavigation({available:true,hasReview:false,draft:{phase:'idle'}}),false);
 for(const phase of ['permission','preparing','recording','stopping','ready','playing','loading','clearing','blocked','error'])assert.equal(recordingBlocksNavigation({available:true,hasReview:false,draft:{phase}}),true,phase);
 assert.equal(recordingBlocksNavigation({available:true,hasReview:true,draft:{phase:'idle'}}),true);
 assert.equal(recordingBlocksNavigation({available:false,hasReview:true,draft:{phase:'recording'}}),false);
});
