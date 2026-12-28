import test from 'node:test';import assert from 'node:assert/strict';
import {createRecentScrollOwnership,isOwnedScrollResize} from '../src/recent-scroll-ownership.ts';
import {createRecentLatestFollow} from '../src/recent-latest-follow.ts';

// Replaces the former assumption that a clamped ACK completed all destinations.
// A/B native traces 2026-11-08T10-14-07.272Z / 10-14-56.268Z show restoration.
test('clamped acknowledgement retains unreachable originals until native extent restoration',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(0);s.command(t,1000,2000);s.command(t,1500,2000);
  assert.equal(s.observe(t,500,500),'command');
  assert.equal(s.observe(t,1500,2000),'command');
  assert.equal(s.observe(t,1000,2000),'external');
});

test('own nonanimated command is consumed once; native AX movement then retires follow',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(200);assert.equal(s.command(t,600,1000),true);
  assert.equal(s.observe(t,600,1000),'command');assert.equal(s.observe(t,450,1000),'external');
  assert.equal(s.command(t,600,1000),false);assert.equal(s.observe(t,300,1000),'inactive');
});
test('external scroll cancels async measurements and content/viewport updates cannot rearm it',()=>{
  const s=createRecentScrollOwnership(),f=createRecentLatestFollow(()=>true),t=s.arm(500);f.arm();const measured=f.capture()!;
  if(s.observe(t,300,1000)==='external')f.cancel();
  f.geometry();f.geometry(false);assert.equal(f.capture(),null);assert.deepEqual(f.plan(measured,null),{kind:'idle'});
  // Only explicit newly completed latest rows create a new owner.
  const next=s.arm(300);f.arm();assert.equal(s.command(t,900,1000),false);assert.equal(s.command(next,900,1000),true);
});
test('layout/content extent change before command acknowledgement clamps the expected target',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(500);s.command(t,1000,1000);
  assert.equal(s.observe(t,750,750),'command');assert.equal(s.observe(t,750,750),'command');
  assert.equal(s.observe(t,600,750),'external');
});
test('native clamp and subpixel rounding do not misclassify an own command',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(900);
  assert.equal(s.observe(t,700,700),'stationary');s.command(t,500,700);
  assert.equal(s.observe(t,500.4,700),'command');assert.equal(s.observe(t,500,700),'stationary');
  assert.equal(s.observe(t,498,700),'external');
});
test('retired owner late scroll and command cannot affect the replacement owner',()=>{
  const s=createRecentScrollOwnership(),old=s.arm(50);s.command(old,800,1000);s.retire();const fresh=s.arm(10);
  assert.equal(s.observe(old,800,1000),'inactive');assert.equal(s.command(old,900,1000),false);
  assert.equal(s.observe(fresh,10,1000),'stationary');s.command(fresh,20,1000);assert.equal(s.observe(fresh,20,1000),'command');
});
test('unexpected intermediate movement is conservative and never retries a positioning command',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(100);s.command(t,500,1000);
  assert.equal(s.observe(t,200,1000),'external');assert.equal(s.observe(t,500,1000),'inactive');
});
test('many subpixel accessibility steps eventually count as movement rather than drifting the baseline',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(500);
  assert.equal(s.observe(t,499.6,1000),'stationary');assert.equal(s.observe(t,499.2,1000),'stationary');
  assert.equal(s.observe(t,498.8,1000),'external');
});
test('several own commands before native scroll callbacks do not cancel the retry alignment owner',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(500);
  s.command(t,600,1200);s.command(t,728,1200);
  assert.equal(s.observe(t,600,1200),'command');assert.equal(s.observe(t,728,1200),'command');
  assert.equal(s.observe(t,728,1200),'stationary');
  assert.equal(s.observe(t,600,1200),'external'); // consumed target is not a permanent allowlist
});
test('clamped outstanding commands remain attributable and the journal cannot grow without bound',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(0);
  for(let i=1;i<=16;i++)assert.equal(s.command(t,i*10,1000),true);
  assert.equal(s.command(t,170,1000),false);
  assert.equal(s.observe(t,10,1000),'command');assert.equal(s.command(t,170,1000),true);
  assert.equal(s.observe(t,30,30),'command');
  s.retire();assert.equal(s.observe(t,170,1000),'inactive');
});
test('coalesced newest command consumes older destinations before AX revisits them',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(500);s.command(t,600,1200);s.command(t,728,1200);
  assert.equal(s.observe(t,728,1200),'command');
  assert.equal(s.observe(t,600,1200),'external');
});
test('numeric passive B trace accepts original restoration after intermediate clamped command',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(247.636);
  assert.equal(s.command(t,247.636,551.273-303.636),true);
  // Content first grows, but the native ACK still describes an earlier tiny extent.
  assert.equal(s.observe(t,36.727,340.364-303.636),'command');
  assert.equal(s.command(t,36.727,340.364-303.636),true);
  assert.equal(s.observe(t,36.727,340.364-303.636),'command');
  assert.equal(s.observe(t,247.636,4596.727-303.636),'command');
  assert.equal(s.observe(t,36.727,4596.727-303.636),'external');
});
test('numeric B commands also accept restoration before the intermediate command acknowledgement',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(247.636);
  s.command(t,247.636,551.273-303.636);
  assert.equal(s.observe(t,36.727,340.364-303.636),'command');
  s.command(t,36.727,340.364-303.636);
  assert.equal(s.observe(t,247.636,4596.727-303.636),'command');
  assert.equal(s.observe(t,36.727,4596.727-303.636),'command');
  assert.equal(s.observe(t,247.636,4596.727-303.636),'external');
});
test('settled alignment clears unreachable original credits without disabling later own resize commands',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(0);s.command(t,1000,2000);s.observe(t,500,500);
  assert.equal(s.settled(t),true);assert.equal(s.command(t,550,2000),true);
  assert.equal(s.observe(t,550,2000),'command');assert.equal(s.observe(t,1000,2000),'external');
});
test('retirement clears retained clamp credits and stale settlement cannot clear a new owner journal',()=>{
  const s=createRecentScrollOwnership(),old=s.arm(0);s.command(old,1000,2000);s.observe(old,500,500);
  const next=s.arm(0);s.command(next,700,2000);assert.equal(s.settled(old),false);
  assert.equal(s.observe(next,700,2000),'command');assert.equal(s.observe(next,1000,2000),'external');
});
test('content-layout then stale clamp ACK and restored extent each renew measurement, without requiring another layout',()=>{
  const s=createRecentScrollOwnership(),t=s.arm(247.636),f=createRecentLatestFollow(()=>true,1);f.arm();
  s.command(t,247.636,551.273-303.636);
  assert.equal(f.plan(f.capture()!,null).kind,'end');assert.equal(f.plan(f.capture()!,null).kind,'idle');
  let content=4596.728; // content-layout already arrived before older native event
  const observe=(offset:number,nextContent:number)=>{
    const result=s.observe(t,offset,nextContent-303.636);
    if(isOwnedScrollResize(result,303.636,content,303.636,nextContent))f.geometry();
    content=nextContent;return result;
  };
  assert.equal(observe(36.727,340.364),'command');assert.equal(f.plan(f.capture()!,null).kind,'end');
  s.command(t,36.727,340.364-303.636);
  assert.equal(observe(247.636,4596.727),'command');assert.equal(f.plan(f.capture()!,null).kind,'end');
  assert.equal(f.plan(f.capture()!,null).kind,'idle');
  assert.equal(isOwnedScrollResize('command',303.636,4596.727,303.636,4596.727),false);
});
test('AX or retired owner extent changes never acquire another measurement budget',()=>{
  for(const result of ['external','inactive'] as const)assert.equal(isOwnedScrollResize(result,300,500,200,2000),false);
  assert.equal(isOwnedScrollResize('stationary',300,500,200,2000),true);
  assert.equal(isOwnedScrollResize('command',300,500,NaN,2000),false);
});


test('reachable earlier native command arriving after settled geometry remains owned and can be corrected, while unrelated movement retires',()=>{
 const c=createRecentScrollOwnership(),t=c.arm(11315.272);
 assert(c.command(t,11333.818,11361.818));assert(c.command(t,11423.636,11470.182));
 assert.equal(c.observe(t,11333.818,11361.818),'command');assert(c.command(t,11333.818,11361.818));
 assert.equal(c.observe(t,11423.636,11470.182),'command');assert(c.settled(t,11470.182));
 assert.equal(c.observe(t,11333.818,11470.182),'command');assert(c.command(t,11424.636,11470.182));assert.equal(c.observe(t,11424.636,11470.182),'command');assert(c.settled(t,11470.182));
 assert.equal(c.observe(t,11200,11470.182),'external');assert.equal(c.command(t,11424,11470),false);
 const v=createRecentScrollOwnership(),u=v.arm(0);v.command(u,900,1000);assert.equal(v.observe(u,500,500),'command');v.settled(u,500);assert.equal(v.observe(u,900,1000),'external');
});
