import test from 'node:test';import assert from 'node:assert/strict';
import {createChatScrollFollow} from '../src/chat-scroll-follow.ts';
function fixture(){const follow=createChatScrollFollow(()=>true);follow.messages(['m1']);follow.layout(500);follow.content(1500);assert.equal(follow.take(),'entry');return follow;}

test('viewport shrink reported by onScroll before onLayout still follows a reader previously at end',()=>{const follow=fixture();follow.scroll(1000,500,1500);assert.equal(follow.pending(),false);follow.scroll(1000,280,1500);follow.layout(280);assert.equal(follow.take(),'resize');});

test('the same event order must preserve older-history reading intent rather than force an end jump',()=>{const follow=fixture();follow.scroll(200,500,1500);follow.scroll(200,280,1500);follow.layout(280);assert.equal(follow.pending(),false);assert.equal(follow.take(),null);});

test('user drag during viewport change wins over automatic keyboard following',()=>{const follow=fixture();follow.scroll(1000,500,1500);follow.drag(true);follow.scroll(1000,280,1500);follow.layout(280);follow.drag(false);assert.equal(follow.take(),null);});

test('pending explicit own-send survives reordered viewport metrics and still waits for appended content',()=>{const follow=fixture();follow.scroll(200,500,1500);assert(follow.ownSend('m2'));follow.scroll(200,280,1500);follow.layout(280);assert.equal(follow.take(),null);follow.messages(['m1','m2']);follow.content(1600);follow.messageLayout('m2');assert.equal(follow.take(),'own-send');});
