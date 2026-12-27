import test from 'node:test';import assert from 'node:assert/strict';
import {createRecentScrollTraceBuffer,type RecentScrollObservation} from '../src/recent-scroll-observation.ts';
const asEvent=(v:unknown)=>v as RecentScrollObservation;
test('bounded nonreactive trace keeps recent immutable entries and explicit dropped count',()=>{
  const b=createRecentScrollTraceBuffer({limit:2});
  b.record({event:'arm',rows:25});const before=b.snapshot();
  b.record({event:'scroll',scroll:'external',offset:100});b.record({event:'cancel',reason:'external'});
  assert.deepEqual(b.snapshot().map(e=>[e.sequence,e.event]),[[2,'scroll'],[3,'cancel']]);
  assert.deepEqual(b.stats(),{recorded:3,droppedCount:1});assert.equal(before.length,1);
  assert.ok(Object.isFrozen(before));assert.ok(Object.isFrozen(before[0]));
});
test('reject unknown private fields, symbols and arbitrary event/error strings without copying them',()=>{
  const b=createRecentScrollTraceBuffer();let touched=false;
  b.record(asEvent({event:'arm',get token(){touched=true;throw Error('private');}}));
  for(const input of [{event:'arm',body:'private'},{event:'error',reason:'raw-private'},
    {event:'cancel',reason:'token-here'},{event:'scroll',scroll:'unknown'},
    {event:'arm',[Symbol('secret')]:true}])b.record(asEvent(input));
  assert.equal(touched,false);assert.deepEqual(b.snapshot(),[]);
});
test('capture whitelisted getters once and retain no reference to caller mutations',()=>{
  const b=createRecentScrollTraceBuffer();let eventReads=0,offsetReads=0;const payload={
    get event(){eventReads++;return 'scroll' as const;},get offset(){offsetReads++;return 100;},scroll:'command' as const};
  b.record(payload);assert.equal(eventReads,1);assert.equal(offsetReads,1);
  payload.scroll='external' as 'command';assert.equal(b.snapshot()[0].scroll,'command');
});
test('nonfinite, oversized, invalid count and nonboolean metadata are discarded safely',()=>{
  const b=createRecentScrollTraceBuffer();
  for(const input of [{event:'scroll',offset:NaN},{event:'scroll',offset:Infinity},{event:'scroll',offset:1e9},
    {event:'gate',rows:-1},{event:'gate',pending:0.5},{event:'arm',ready:'yes'},null,[],{rows:25}])b.record(asEvent(input));
  b.record(asEvent({get event(){throw Error('sensitive exception');}}));
  assert.deepEqual(b.stats(),{recorded:0,droppedCount:0});
});
test('all diagnostic phases accept only enumerated metadata with serializable primitive output',()=>{
  const b=createRecentScrollTraceBuffer();b.record({event:'gate',ready:true,active:true,busy:false,sending:false,pending:0,provisional:0,rows:25,older:false});
  b.record({event:'tail-measured',targetTop:-50,targetWidth:300,targetHeight:0,owner:true,tail:true});
  b.record({event:'frame-skipped',reason:'zero-size'});b.record({event:'plan',decision:'end'});
  assert.equal(JSON.parse(JSON.stringify(b.snapshot())).length,4);
  assert.deepEqual(b.stats(),{recorded:4,droppedCount:0});
});
test('invalid capacities reject genericly and maximum buffer remains bounded',()=>{
  for(const limit of [0,-1,2049,1.5,NaN])assert.throws(()=>createRecentScrollTraceBuffer({limit}),/^Error: Observation unavailable$/);
  const b=createRecentScrollTraceBuffer({limit:2048});for(let i=0;i<2050;i++)b.record({event:'geometry',resetBudget:true});
  assert.equal(b.snapshot().length,2048);assert.deepEqual(b.stats(),{recorded:2050,droppedCount:2});
});
