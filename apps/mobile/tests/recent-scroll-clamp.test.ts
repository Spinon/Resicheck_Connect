import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecentScrollOwnership} from '../src/recent-scroll-ownership.ts';

// Web, sending a photo: the closing composer leaves 4087 of content in a list of
// 524, so the browser moves 3922 back to 3563. Its event already carries 4349/580.
test('a scroll the browser pulled back to the previous layout keeps following',()=>{
 const scroll=createRecentScrollOwnership(),ticket=scroll.arm(3922);
 assert.equal(scroll.observe(ticket,3563,4349-580,4087-524),'stationary');
 assert.equal(scroll.command(ticket,3769,3769),true);
 assert.equal(scroll.observe(ticket,3769,3769,3769),'command');
});
test('any other move up is still the person scrolling',()=>{
 const scroll=createRecentScrollOwnership();
 assert.equal(scroll.observe(scroll.arm(3922),3400,3769,3563),'external');
 assert.equal(scroll.observe(scroll.arm(3500),3300,3769,3563),'external','the layout did not force this one');
 const ticket=scroll.arm(3922);
 assert.equal(scroll.observe(ticket,3563,3769,3563),'stationary');
 assert.equal(scroll.observe(ticket,3400,3769,3769),'external');
});
// Web keeps the visible messages in place when one above grows, moving the scroll down.
test('a browser that moves the scroll down to hold its place keeps following; elsewhere it stops',()=>{
 const web=createRecentScrollOwnership(true),ticket=web.arm(3057);
 assert.equal(web.observe(ticket,3141,3403),'stationary');
 assert.equal(web.observe(ticket,3057,3403),'external','going up from there is the person');
 const native=createRecentScrollOwnership();
 assert.equal(native.observe(native.arm(3057),3141,3403),'external');
});
// Android can report one command twice, rounded to pixels on either side of it.
test('a second report of the same command is not the person, however it was rounded',()=>{
 const scroll=createRecentScrollOwnership(),ticket=scroll.arm(3716);
 scroll.command(ticket,3660.4,3660.4);
 assert.equal(scroll.observe(ticket,3659.5,3660.4),'command');
 assert.equal(scroll.observe(ticket,3660.9,4002),'command');
 assert.equal(scroll.observe(ticket,3658,4002),'external');
});
