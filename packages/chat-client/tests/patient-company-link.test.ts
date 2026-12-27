import test from 'node:test';import assert from 'node:assert/strict';
import {createPatientCompanyLinkCodec} from '../src/patient-company-link.ts';
const origin='https://connect.example.invalid',id='7a000000-0000-4000-8000-000000000001',url=origin+'/v1/patient-companies/'+id;
test('canonical public locator roundtrips with no membership, role or credential fields',()=>{
 const c=createPatientCompanyLinkCodec({origin});assert.equal(c.encode({companyId:id}),url);const i=c.parse(url);assert.deepEqual(i,{version:1,companyId:id});assert(Object.isFrozen(i));assert(Object.isFrozen(c));
});
test('origin and input getters are snapshotted exactly once',()=>{
 let reads=0;const options={get origin(){reads++;return reads===1?origin:'https://changed.example.invalid';}},c=createPatientCompanyLinkCodec(options);assert.equal(reads,1);let ids=0;assert.equal(c.encode({get companyId(){ids++;return ids===1?id:'invalid';}}),url);assert.equal(ids,1);assert.deepEqual(c.parse(url),{version:1,companyId:id});
});
test('origin configuration rejects credentials, ports, paths and canonicalization surprises',()=>{
 for(const value of ['http://connect.example.invalid',origin+'/',origin+':443',origin+':444',origin+'/path',origin+'?q',origin+'#x','https://user@connect.example.invalid','https://127.0.0.1','https://[::1]','https://localhost','HTTPS://connect.example.invalid','https://CONNECT.example.invalid','https://bad_host.example.invalid','https://é.example.invalid',' '+origin,'https://'+('a'.repeat(64))+'.invalid'])assert.throws(()=>createPatientCompanyLinkCodec({origin:value}),/^Error: Company link unavailable$/);
});
test('malformed or authority-bearing inputs cannot be encoded',()=>{
 const c=createPatientCompanyLinkCodec({origin});for(const input of [null,{},[],{companyId:id.toUpperCase()},{companyId:'bad'},{companyId:id,role:'staff'},{companyId:id,token:'secret'},{companyId:id,[Symbol('extra')]:true},Object.create({companyId:id})])assert.throws(()=>c.encode(input as {companyId:string}),/^Error: Company link unavailable$/);
});
test('URI variants, foreign origins and redirects are rejected without echoing input',()=>{
 const c=createPatientCompanyLinkCodec({origin});
 for(const value of [null,{},url+'/',url+'?',url+'#',url+'?role=staff',url+'#token=SECRET',url.replace(origin,origin+'.evil.invalid'),url.replace('https:','http:'),url.replace('https://','https://user@'),url.replace('/v1/','/a/../v1/'),url.replace('/v1/','/v1//'),url.replace('/v1/','\\v1/'),url.replace(id,'%37'+id.slice(1)),url.replace(id,id.toUpperCase()),url.replace('/patient-companies/','/staff-invites/'),url+'\n','x'.repeat(1025)]){
  assert.throws(()=>c.parse(value),/^Error: Company link unavailable$/);
 }
});
