import test from 'node:test';
import assert from 'node:assert/strict';
import {createIdentifierEditor, editRegistrationInput, formatRegistrationIdentifier} from '../src/registration-identifiers.ts';
import {createCompanyPreviewDraft} from '../src/company-preview-draft.ts';
import {validateCompany} from '../src/registration-forms.ts';

const raw='12ABC34501DE35', masked='12.ABC.345/01DE-35';
for(const android of [true,false]){
 test('CNPJ '+(android?'Android':'Web')+' keeps preview and submission aligned throughout an edit',()=>{
  const draft=createCompanyPreviewDraft({cnpj:'',name:'Exemplo',address:'',phone:''});
  let editor=createIdentifierEditor();
  function edit(text){
   const next=editRegistrationInput('cnpj',editor,text,android);
   editor=next.editor;
   if(android) assert.equal(editor.text,text);
   const cnpj=formatRegistrationIdentifier('cnpj',editor.text);
   assert.equal(cnpj,next.formatted);
   draft.edit('cnpj',next.formatted);
   const capture=draft.begin();
   const form=validateCompany({...draft.values(),cnpj,tradeName:''});
   assert.equal(capture?.cnpj,form.ok?form.value.cnpj:undefined);
   return capture?.cnpj;
  }
  for(const digit of raw)edit(editor.text+digit);
  assert.equal(formatRegistrationIdentifier('cnpj',editor.text),masked);
  assert.equal(draft.begin()?.cnpj,raw);
  assert.equal(edit(editor.text.slice(0,-1)),undefined);
  assert.equal(edit(editor.text+'5'),raw);
  assert.equal(edit(''),undefined);
  assert.equal(edit(masked.toLowerCase()),raw);
  assert.equal(edit(raw+'0'),undefined);
  assert.equal(edit(raw+'!'),undefined);
  assert.equal(edit(raw),raw);
  // An intermediate native event can carry only part of the mask.
  assert.equal(edit('12.ABC34501DE35'),raw);
 });
}
