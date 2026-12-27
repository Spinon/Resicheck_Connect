import test from 'node:test';import assert from 'node:assert/strict';
import {analyzeRegistrationIdentifier as analyze,normalizeRegistrationIdentifier as normalize,formatRegistrationIdentifier as format,createIdentifierEditor,editRegistrationIdentifier as edit,selectRegistrationIdentifier as select,beginRegistrationIdentifierSelection as beginSelection,type RegistrationIdentifier,type IdentifierEditor} from '../src/registration-identifiers.ts';
import {validateProfile,validateCompany} from '../src/registration-forms.ts';
const cpf='00000000191',cpfMask='000.000.001-91',numericCnpj='00000000000191',numericMask='00.000.000/0001-91',cnpj='AB000000001053',cnpjMask='AB.000.000/0010-53';
const compact=(kind:RegistrationIdentifier,text:string)=>text.replace(kind==='cpf'?/[.-]/g:/[.\/-]/g,'');
const initial=(kind:RegistrationIdentifier,text:string)=>edit(kind,createIdentifierEditor(),text);
// Explicit user gesture followed by the native range, not a stale text event.
const caret=(state:IdentifierEditor,start:number,end=start)=>select(beginSelection(state),{start,end});
const type=(kind:RegistrationIdentifier,state:IdentifierEditor,value:string)=>edit(kind,state,state.text.slice(0,state.selection.start)+value+state.text.slice(state.selection.end));
const profile=(value:string)=>validateProfile({name:'Synthetic mask',cpf:value});
const company=(value:string)=>validateCompany({name:'Synthetic company',cnpj:value,address:'',phone:''});

test('complete raw and exact formatted inputs preserve the established canonical payload contract',()=>{
 for(const value of [cpf,cpfMask]){assert.equal(normalize('cpf',value),cpf);assert.deepEqual(profile(value),{ok:true,value:{name:'Synthetic mask',cpf}});}
 for(const [raw,mask] of [[numericCnpj,numericMask],[cnpj,cnpjMask]])for(const value of [raw,mask,mask.toLowerCase()]){assert.equal(normalize('cnpj',value),raw);const result=company(value);assert(result.ok);assert.equal(result.value.cnpj,raw);}
});
test('CPF and numeric/alphanumeric CNPJ are masked progressively without a trailing separator',()=>{
 const expected=['','0','00','000','000.0','000.00','000.000','000.000.0','000.000.00','000.000.001','000.000.001-9',cpfMask];
 for(let size=0;size<=cpf.length;size++)assert.equal(format('cpf',cpf.slice(0,size)),expected[size]);
 for(const [size,text] of [[2,'AB'],[3,'AB.0'],[5,'AB.000'],[6,'AB.000.0'],[8,'AB.000.000'],[9,'AB.000.000/0'],[12,'AB.000.000/0010'],[13,'AB.000.000/0010-5'],[14,cnpjMask]] as const)assert.equal(format('cnpj',cnpj.slice(0,size).toLowerCase()),text);
 assert.equal(format('cnpj',numericCnpj),numericMask);
});
test('ordinary typing tracks the caret through every inserted separator and preserves leading zeros',()=>{
 for(const [kind,value] of [['cpf',cpf],['cnpj',cnpj.toLowerCase()]] as const){let state=createIdentifierEditor();for(const char of value){state=type(kind,state,char);assert.equal(state.selection.start,state.text.length);assert.equal(state.selection.end,state.text.length);state=caret(state,state.text.length);}assert.equal(normalize(kind,state.text),value.toUpperCase());}
});
test('full raw or formatted paste replaces the selected range and positions the caret at the displayed end',()=>{
 for(const [kind,raw,mask] of [['cpf',cpf,cpfMask],['cnpj',numericCnpj,numericMask],['cnpj',cnpj.toLowerCase(),cnpjMask]] as const)for(const input of [raw,mask.toLowerCase()]){const partial=initial(kind,'123'),old=caret(partial,0,partial.text.length),next=edit(kind,old,input);assert.equal(next.text,mask);assert.deepEqual(next.selection,{start:mask.length,end:mask.length});assert.equal(normalize(kind,next.text),raw.toUpperCase());}
});
test('backspace from the end removes data and obsolete separators until the field is empty',()=>{
 for(const [kind,value] of [['cpf',cpf],['cnpj',cnpj]] as const){let state=initial(kind,value);for(let left=value.length-1;left>=0;left--){state=caret(state,state.text.length);state=edit(kind,state,state.text.slice(0,-1));assert.equal(compact(kind,state.text),value.slice(0,left));assert.equal(state.selection.start,state.text.length);}assert.equal(state.text,'');assert.equal(normalize(kind,state.text),null);}
});
test('backspace immediately after a generated CPF separator removes the preceding digit in one edit',()=>{
 const raw='12345678909',masked='123.456.789-09';
 for(const [position,dataIndex,expectedCaret] of [[3,2,2],[7,5,6],[11,8,10]]){const old=caret(initial('cpf',raw),position!+1),native=masked.slice(0,position)+masked.slice(position!+1),next=edit('cpf',old,native);assert.equal(compact('cpf',next.text),raw.slice(0,dataIndex)+raw.slice(dataIndex!+1));assert.deepEqual(next.selection,{start:expectedCaret,end:expectedCaret});assert.equal(normalize('cpf',next.text),null);}
});
test('Delete immediately before a separator removes the following digit and retains the logical caret',()=>{
 const raw='12345678909',masked='123.456.789-09';
 for(const [position,dataIndex] of [[3,3],[7,6],[11,9]]){const old=caret(initial('cpf',raw),position!),next=edit('cpf',old,masked.slice(0,position)+masked.slice(position!+1));assert.equal(compact('cpf',next.text),raw.slice(0,dataIndex)+raw.slice(dataIndex!+1));assert.deepEqual(next.selection,{start:position,end:position});}
});
test('all CNPJ separators support backspace and forward deletion without losing unrelated alphanumeric positions',()=>{
 for(const position of [2,6,10,15])for(const backwards of [true,false]){const old=caret(initial('cnpj','12ABC34501DE35'),position+(backwards?1:0)),native=old.text.slice(0,position)+old.text.slice(position+1),next=edit('cnpj',old,native);const dataIndex=compact('cnpj',old.text.slice(0,position)).length-(backwards?1:0),raw='12ABC34501DE35';assert.equal(compact('cnpj',next.text),raw.slice(0,dataIndex)+raw.slice(dataIndex+1));}
});
test('deleting only a selected separator does not invent an adjacent-character deletion',()=>{
 const old=caret(initial('cpf','12345678909'),3,4),next=edit('cpf',old,'123456.789-09');assert.equal(next.text,'123.456.789-09');assert.deepEqual(next.selection,{start:3,end:3});
});
test('selection replacement spanning punctuation preserves the replacement and the exact surviving digits',()=>{
 const old=caret(initial('cpf','12345678909'),2,6),next=edit('cpf',old,'1206.789-09');assert.equal(next.text,'120.678.909');assert.deepEqual(next.selection,{start:3,end:3});assert.equal(compact('cpf',next.text),'120678909');
});
test('middle edits in repeated digits use the actual previous selection instead of jumping to the suffix',()=>{
 let old=caret(initial('cpf','000000'),1),next=type('cpf',old,'0');assert.equal(next.text,'000.000.0');assert.deepEqual(next.selection,{start:2,end:2});
 old=caret(initial('cpf',cpf),1);next=edit('cpf',old,old.text.slice(1));assert.deepEqual(next.selection,{start:0,end:0});assert.equal(compact('cpf',next.text),cpf.slice(1));
});
test('one stale pre-format selection event is ignored; native acknowledgement and subsequent taps remain usable',()=>{
 const state=initial('cpf',cpf);assert.deepEqual(state.selection,{start:14,end:14});assert.deepEqual(state.pendingNativeSelection,{start:11,end:11});
 const stale=select(state,{start:11,end:11});assert.deepEqual(stale.selection,{start:14,end:14});assert.equal(stale.pendingNativeSelection,null);
 assert.deepEqual(select(stale,{start:11,end:11}).selection,{start:11,end:11});assert.deepEqual(select(state,{start:2,end:5}).selection,{start:2,end:5});assert.equal(select(state,{start:14,end:14}).pendingNativeSelection,null);
});
test('an explicit touch accepts even the exact offset of a pending pre-format caret',()=>{
 const pasted=initial('cpf',cpf),touched=beginSelection(pasted);assert.equal(touched.pendingNativeSelection,null);assert.deepEqual(select(touched,{start:11,end:11}).selection,{start:11,end:11});assert.equal(pasted.pendingNativeSelection?.start,11);
});
test('CPF letters, Unicode digits, whitespace and unsupported separators are retained and rejected, never silently filtered',()=>{
 for(const value of ['x'+cpf,cpf+'x',cpf+' ',cpf+'\u200b',cpf.replace('0','０'),cpf.replace('0','𝟘'),cpf.replace('0','0/'),cpf.replace('0','0_')]){const next=initial('cpf',value);assert.equal(next.text,value);assert.equal(analyze('cpf',value).issue,'unsupported-character');assert.equal(normalize('cpf',next.text),null);assert.equal(profile(next.text).ok,false);}
});
test('overlength raw and masked identifiers remain overlength, visible and un-submittable',()=>{
 for(const [kind,raw] of [['cpf',cpf],['cnpj',cnpj]] as const)for(const value of [raw+'9',format(kind,raw)+'9']){const next=initial(kind,value);assert.equal(next.text,value);assert.equal(analyze(kind,next.text).issue,'too-long');assert.equal(normalize(kind,next.text),null);assert.equal(kind==='cpf'?profile(next.text).ok:company(next.text).ok,false);}
});
test('CNPJ uppercases ASCII only; Unicode expansion and letters in the final two positions never become valid data',()=>{
 for(const value of ['ß2ABC34501DE35','12ABC34501DÉ35','12ABC34501DE\u200b35']){assert(initial('cnpj',value).text.includes(value.includes('ß')?'ß':value.includes('É')?'É':'\u200b'));assert.equal(normalize('cnpj',initial('cnpj',value).text),null);assert.equal(company(initial('cnpj',value).text).ok,false);}
 const bad=initial('cnpj','ab0000000010a3');assert.equal(bad.text,'AB.000.000/0010-A3');assert.equal(analyze('cnpj',bad.text).issue,'check-digit-character');assert.equal(normalize('cnpj',bad.text),null);assert.equal(company(bad.text).ok,false);
});
test('normalization remains strict for malformed full masks and does not validate mutated check digits',()=>{
 for(const value of ['000-00000191','000.000.001/91',' '+cpf,cpf+' '])assert.equal(normalize('cpf',value),null);
 const mutated=cpf.slice(0,-1)+'2';assert.equal(normalize('cpf',mutated),mutated);assert.equal(profile(format('cpf',mutated)).ok,false);
 assert.equal(normalize('cnpj','AB-000000001053'),null);
});
test('clearing and invalid-input correction are reversible and never mutate an earlier editor snapshot',()=>{
 const before=initial('cpf',cpf),invalid=type('cpf',caret(before,before.text.length),'a');assert.equal(invalid.text,cpfMask+'a');assert.equal(before.text,cpfMask);assert(Object.isFrozen(before));
 const repaired=edit('cpf',caret(invalid,invalid.text.length),invalid.text.slice(0,-1));assert.equal(repaired.text,cpfMask);assert.equal(normalize('cpf',repaired.text),cpf);
 assert.equal(edit('cpf',caret(repaired,0,repaired.text.length),'').text,'');assert.deepEqual(createIdentifierEditor(),{text:'',selection:{start:0,end:0},pendingNativeSelection:null});
});
