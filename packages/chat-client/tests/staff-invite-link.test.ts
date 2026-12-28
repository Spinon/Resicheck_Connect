import test from 'node:test';
import assert from 'node:assert/strict';
import {createStaffInviteLinkCodec,type StaffInviteLinkInput} from '../src/staff-invite-link.ts';

// Public synthetic fixtures, never issued invitations or real bearer tokens.
const origin='https://connect.example.invalid';
const inviteId='10000000-0000-4000-8000-000000000001';
const token='0123456789abcdef'.repeat(4);
const codec=()=>createStaffInviteLinkCodec({origin});
const link=origin+'/v1/staff-invites/'+inviteId+'#token='+token;
function rejectsSafely(action:()=>unknown){
  assert.throws(action,(error:unknown)=>{
    assert(error instanceof Error);assert.equal(error.message,'Invitation unavailable');
    assert(!String(error).includes(token));assert(!String(error).includes(origin));return true;
  });
}

test('canonical copy/parse/encode roundtrip returns only a frozen v1 intent',()=>{
  const api=codec(),encoded=api.encode({inviteId,token});assert.equal(encoded,link);
  const intent=api.parse(encoded.slice());
  assert.deepEqual(intent,{version:1,inviteId,token});assert(Object.isFrozen(intent));assert(Object.isFrozen(api));
  assert.equal(api.encode(intent),link);
  const url=new URL(link);assert.equal(url.search,'');assert.equal(url.hash,'#token='+token);
  assert(!url.pathname.includes(token));
});

test('trusted canonical HTTPS origins are exact and configuration is captured once',()=>{
  let reads=0;const api=createStaffInviteLinkCodec({get origin(){return ++reads===1?origin:'https://attacker.example.invalid';}});
  assert.equal(api.encode({inviteId,token}),link);assert.equal(api.parse(link).inviteId,inviteId);assert.equal(reads,1);
  for(const invalid of [origin+'/',origin+'?',origin+'#',origin+'/path',origin+':443','http://connect.example.invalid',
    'HTTPS://connect.example.invalid','https://CONNECT.example.invalid','https://user:password@connect.example.invalid',
    'https://connect.example.invalid.','https://connect..example.invalid','https://127.0.0.1','https://[::1]',
    'https://localhost','https://bad_host.example.invalid','https://connéct.example.invalid',' '+origin,origin+'\n',origin+'\u0000']){
    rejectsSafely(()=>createStaffInviteLinkCodec({origin:invalid}));
  }
  rejectsSafely(()=>createStaffInviteLinkCodec({get origin():string{throw Error(link);}}));
});

test('encode snapshots only projected primitives and never invokes unknown fields',()=>{
  const reads={inviteId:0,token:0};
  const input={get inviteId(){return ++reads.inviteId===1?inviteId:'invalid';},get token(){return ++reads.token===1?token:'invalid';},
    get role(){throw Error('Unrequested role');},get email(){throw Error('Unrequested personal data');}};
  assert.equal(codec().encode(input),link);assert.deepEqual(reads,{inviteId:1,token:1});
  assert.deepEqual(Object.keys(codec().parse(link)),['version','inviteId','token']);
  rejectsSafely(()=>codec().encode({get inviteId():string{throw Error(link);},token}));
});

test('encode rejects invalid primitive UUID/token values rather than normalizing them',()=>{
  for(const id of [inviteId.toUpperCase().replace('10000000','AAAAAAAA'),' '+inviteId,inviteId+'/',inviteId+'\n','invalid',null,123]){
    rejectsSafely(()=>codec().encode({inviteId:id,token} as StaffInviteLinkInput));
  }
  for(const value of [token.toUpperCase(),token.slice(1),token+'0','g'.repeat(64),token+'\n',' '+token,null,{},123]){
    rejectsSafely(()=>codec().encode({inviteId,token:value} as StaffInviteLinkInput));
  }
});

test('parse denies other origins, credentials and URL normalization ambiguities',()=>{
  for(const value of [link.replace(origin,'http://connect.example.invalid'),link.replace(origin,'https://other.example.invalid'),
    link.replace(origin,origin+'.attacker.invalid'),link.replace(origin,'https://user:password@connect.example.invalid'),
    link.replace(origin,'https://CONNECT.example.invalid'),link.replace(origin,origin+':443'),
    link.replace(origin,'https://connect.example.invalid.'),link.replace(origin,'https://connéct.example.invalid'),
    link.replace('/v1/','/x/../v1/'),link.replace('/v1/','//v1/'),link.replace('/v1/','/v%31/'),link.replace('/v1/','\\v1/'),
    ' '+link,link+'\n',link.replace('/v1/','/\tv1/'),link+'\u0000'])rejectsSafely(()=>codec().parse(value));
});

test('parse denies query tokens, duplicate fields, extra claims and alternate versions',()=>{
  for(const value of [link.replace('#token=','?token='),link.replace('#token=','?#token='),link.replace('#token=','?role=staff#token='),
    link+'&token='+token,link+'&role=staff',link+'#other',link.replace('#token=','#token='+token+'&token='),
    link.replace('#token=','#TOKEN='),link.replace('#token=','#token%3D'),link.replace('/v1/','/v2/'),
    link.replace(inviteId,inviteId+'/extra'),link.replace(token,'%30'+token.slice(1)),link.slice(0,-1),link+'0',
    link.replace('#token='+token,''),link+'x'.repeat(1024)])rejectsSafely(()=>codec().parse(value));
});

test('parse accepts strings only without invoking coercion or inferring authority',()=>{
  for(const input of [null,undefined,123,{url:link,role:'admin'},{toString(){throw Error(link);}}]){
    rejectsSafely(()=>codec().parse(input as unknown as string));
  }
  const intent=codec().parse(link);assert(!('companyId' in intent));assert(!('userId' in intent));assert(!('accepted' in intent));
});

test('configured ASCII origins roundtrip without choosing a domain or verifying ownership',()=>{
  for(const configured of ['https://connect.example.invalid:8443','https://xn--bcher-kva.example.invalid']){
    const api=createStaffInviteLinkCodec({origin:configured}),encoded=api.encode({inviteId,token});
    assert.equal(encoded,configured+'/v1/staff-invites/'+inviteId+'#token='+token);
    assert.deepEqual(api.parse(encoded),{version:1,inviteId,token});rejectsSafely(()=>api.parse(link));
  }
});
