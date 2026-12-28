import test from 'node:test';
import assert from 'node:assert/strict';
import {createChatScrollFollow} from '../src/chat-scroll-follow.ts';

function conversation(current:()=>boolean){
 const follow=createChatScrollFollow(current);
 follow.messages(['first']);follow.layout(500);follow.content(1500);
 assert.equal(follow.take(),'entry');
 return follow;
}

test('a media layout before the new text layout must not exhaust explicit own-send visibility',()=>{
 const follow=conversation(()=>true);
 follow.scroll(200,500,1500); // User is reading older history before explicitly sending.
 assert(follow.ownSend('sent'));
 follow.messages(['first','sent']); // React committed the new IDs before native layout.
 follow.content(1540); // Existing audio card status grew; new message is not measured yet.
 assert.equal(follow.take(),null); // A scheduled frame may run between the two native measurements.
 follow.content(1700);follow.messageLayout('sent'); // Only now is the newly sent text in measured content.
 assert.notEqual(follow.take(),null,'the explicit send must still reach its newly measured text');
});

test('late media measurements and send requests from a revoked conversation cannot consume a new conversation request',()=>{
 let token=1;
 const old=conversation(()=>token===1);
 old.ownSend('old-sent');token=2;
 const next=conversation(()=>token===2);
 next.scroll(100,500,1500);next.ownSend('next-sent');
 assert.equal(old.content(3000),false);
 assert.equal(old.layout(200),false);
 assert.equal(old.ownSend('old-sent'),false);
 assert.equal(old.take(),null);
 assert.equal(next.take(),null);
 next.messages(['first','next-sent']);next.content(1800);next.messageLayout('next-sent');
 assert.equal(next.take(),'own-send');
 assert.equal(next.take(),null);
});

test('media measurements in one live list cannot satisfy an independent list send measurement',()=>{
 const first=conversation(()=>true),second=conversation(()=>true);
 second.ownSend('second-sent');first.content(2000);
 assert.equal(second.take(),null);
 second.messages(['first','second-sent']);second.content(1600);second.messageLayout('second-sent');
 assert.equal(second.take(),'own-send');
});
