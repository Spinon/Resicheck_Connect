import test from 'node:test';
import assert from 'node:assert/strict';
import {createWebScrollGesture} from '../src/web-scroll-gesture.ts';
import {createRecentScrollOwnership} from '../src/recent-scroll-ownership.ts';

const setup=()=>{let time=10000;const list=new EventTarget(),page=new EventTarget(),gesture=createWebScrollGesture(()=>time);const stop=gesture.listen(list,page);return{list,page,gesture,stop,pass:(ms:number)=>{time+=ms;}};};
const key=(name:string)=>Object.assign(new Event('keydown'),{key:name});

test('a scroll without a gesture is the browser only while the new message settles',()=>{
 const {gesture,pass}=setup();assert.equal(gesture.settling(),false);
 gesture.arm();pass(30);assert.equal(gesture.settling(),true);
 pass(1000);assert.equal(gesture.settling(),false);
});
test('a wheel, a touch or a scroll key makes it the person, also when still coasting',()=>{
 for(const act of [(s:ReturnType<typeof setup>)=>s.list.dispatchEvent(new Event('wheel')),(s:ReturnType<typeof setup>)=>s.list.dispatchEvent(new Event('touchend')),(s:ReturnType<typeof setup>)=>s.page.dispatchEvent(key('PageUp'))]){
  const after=setup();after.gesture.arm();act(after);assert.equal(after.gesture.settling(),false);
  const before=setup();act(before);before.pass(2000);before.gesture.arm();assert.equal(before.gesture.settling(),false);
 }
 const typing=setup();typing.page.dispatchEvent(key('a'));typing.gesture.arm();assert.equal(typing.gesture.settling(),true);
 const gone=setup();gone.stop();gone.gesture.arm();gone.list.dispatchEvent(new Event('wheel'));assert.equal(gone.gesture.settling(),true);
});
// Web: the browser went from 2943 to 2863 for a layout it never reported.
test('an unexplained move keeps following while settling and stops otherwise',()=>{
 const scroll=createRecentScrollOwnership(true);
 assert.equal(scroll.observe(scroll.arm(2943),2863,3731,2943,true),'stationary');
 assert.equal(scroll.observe(scroll.arm(2943),2863,3731,2943,false),'external');
});
