import test from 'node:test';import assert from 'node:assert/strict';
import {isRecentFollowReady,isRecentHistoryPositionReady} from '../src/recent-follow-readiness.ts';
import {createRecentLatestFollow} from '../src/recent-latest-follow.ts';
type C=Parameters<typeof isRecentFollowReady>[0];type H=Parameters<typeof isRecentFollowReady>[1];
const empty=[] as const;
const c:C={status:'active',sending:false,pending:empty,provisional:empty};
const h:H={status:'ready',busy:false,olderWindow:false,messages:[{} as H['messages'][number]]};
const pending=[{} as C['pending'][number]],provisional=[{} as C['provisional'][number]];
function lifecycle(){let cv=c,hv=h;const f=createRecentLatestFollow(()=>isRecentFollowReady(cv,hv));return{
  f,update(nextC:C,nextH:H){cv=nextC;hv=nextH;f.cancel();if(isRecentFollowReady(cv,hv))f.arm();},
};}
test('lost ACK and explicit retry remain unpositioned until final history and footer are settled',()=>{
  const l=lifecycle();l.update(c,h);const old=l.f.capture()!;
  l.update({...c,sending:true,pending},{...h,busy:true});assert.equal(l.f.capture(),null);
  l.update({...c,sending:false,pending},h);assert.equal(l.f.capture(),null); // uncertain, readable pending footer
  l.update({...c,sending:true,pending},h);assert.equal(l.f.capture(),null); // explicit retry pre-refresh complete
  l.update({...c,sending:true,provisional},{...h,busy:true});assert.equal(l.f.capture(),null); // ACK, refresh in flight
  l.update({...c,sending:true},h);assert.equal(l.f.capture(),null); // row reconciled, finally not published yet
  l.update(c,h);assert.ok(l.f.capture());assert.deepEqual(l.f.plan(old,null),{kind:'idle'});
  assert.deepEqual(l.f.plan(l.f.capture()!,null),{kind:'end'});
});
test('ACK with failed refresh never positions an old last row while provisional content remains',()=>{
  const l=lifecycle();l.update({...c,provisional},{...h,status:'failed'});assert.equal(l.f.capture(),null);
  l.update({...c,provisional},h);assert.equal(l.f.capture(),null);
  l.update(c,h);assert.ok(l.f.capture());
});
test('current guard retires a captured callback immediately before the next rendering effect',()=>{
  let currentC=c;const f=createRecentLatestFollow(()=>isRecentFollowReady(currentC,h));f.arm();const old=f.capture()!;
  currentC={...c,sending:true,pending};assert.deepEqual(f.plan(old,null),{kind:'idle'});
  for(const state of ['unavailable','closed'] as const){currentC={...c,status:state};assert.equal(f.capture(),null);}
});
test('older, empty, busy and failed windows never acquire follow even with no pending writes',()=>{
  for(const changed of [{...h,olderWindow:true},{...h,messages:empty},{...h,busy:true},{...h,status:'failed' as const}]){
    const l=lifecycle();l.update(c,changed);assert.equal(l.f.capture(),null);
  }
});

test('authorized cached snapshot may position but cannot trigger normal fresh-history actions',()=>{const cached={...h,status:'loading' as const,busy:true,cachedPresentation:true};assert(isRecentHistoryPositionReady(c,cached));assert(!isRecentFollowReady(c,cached));assert(!isRecentHistoryPositionReady({...c,pending},cached));assert(!isRecentHistoryPositionReady(c,{...cached,cachedPresentation:false}));assert(!isRecentHistoryPositionReady(c,{...cached,status:'failed'}));});
