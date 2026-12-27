import test from 'node:test';import assert from 'node:assert/strict';
import {latestBubbleAdjustment,createRecentLatestFollow} from '../src/recent-latest-follow.ts';
const geometry={viewportTop:100,viewportHeight:300,targetTop:270,targetHeight:180,offset:500,contentHeight:2000};
test('a partly visible bubble is corrected until its whole border box fits, not stopped at70percent',()=>{
  assert.deepEqual(latestBubbleAdjustment(geometry),{kind:'scroll',offset:550,oversized:false});
  assert.deepEqual(latestBubbleAdjustment({...geometry,targetTop:220}),{kind:'settled'});
  assert.deepEqual(latestBubbleAdjustment({...geometry,targetTop:80}),{kind:'scroll',offset:480,oversized:false});
});
test('a bubble taller than the viewport aligns its end without shrinking text',()=>{
  assert.deepEqual(latestBubbleAdjustment({...geometry,targetTop:120,targetHeight:600}),{kind:'scroll',offset:820,oversized:true});
  assert.deepEqual(latestBubbleAdjustment({...geometry,targetTop:-200,targetHeight:600}),{kind:'settled'});
});
test('settled latest tracking survives a later keyboard/footer viewport change',()=>{
  const p=createRecentLatestFollow(()=>true);p.arm();let ticket=p.capture()!;assert.deepEqual(p.plan(ticket,{...geometry,targetTop:200}),{kind:'settled'});
  p.geometry();ticket=p.capture()!;assert.deepEqual(p.plan(ticket,{...geometry,viewportHeight:200,targetTop:200}),{kind:'scroll',offset:580,oversized:false});
});
test('manual drag/context retirement cancels pending and future resize corrections until explicitly rearmed',()=>{
  let current=true;const p=createRecentLatestFollow(()=>current);p.arm();const old=p.capture()!;p.cancel();p.geometry();assert.equal(p.capture(),null);assert.deepEqual(p.plan(old,geometry),{kind:'idle'});
  p.arm();const next=p.capture()!;assert.deepEqual(p.plan(old,geometry),{kind:'idle'});current=false;assert.deepEqual(p.plan(next,geometry),{kind:'idle'});
});
test('async geometry results from before resize are stale and cannot scroll a newer measurement',()=>{
  const p=createRecentLatestFollow(()=>true);p.arm();const old=p.capture()!;p.geometry();assert.deepEqual(p.plan(old,geometry),{kind:'idle'});assert.equal(p.plan(p.capture()!,geometry).kind,'scroll');
});
test('corrections are bounded per geometry change; scroll events do not reset the budget or spin forever',()=>{
  const p=createRecentLatestFollow(()=>true,2);p.arm();assert.equal(p.plan(p.capture()!,null).kind,'end');p.geometry(false);assert.equal(p.plan(p.capture()!,geometry).kind,'scroll');p.geometry(false);assert.equal(p.plan(p.capture()!,geometry).kind,'idle');
  p.geometry();assert.equal(p.plan(p.capture()!,geometry).kind,'scroll');
});
test('invalid or temporarily unreachable measurements wait for a real layout instead of inventing offsets',()=>{
  assert.deepEqual(latestBubbleAdjustment({...geometry,viewportHeight:0}),{kind:'wait'});assert.deepEqual(latestBubbleAdjustment({...geometry,targetTop:NaN}),{kind:'wait'});
  assert.deepEqual(latestBubbleAdjustment({...geometry,contentHeight:800,offset:500}),{kind:'wait'});
});
