import test from 'node:test';import assert from 'node:assert/strict';
import {fileDisplayName} from '../../../packages/text/src/file-display-name.ts';
test('visible document name retains Unicode and does not normalize accents',()=>{const name='Guia e\u0301 👨🏽‍💻 🇧🇷.pdf';assert.equal(fileDisplayName(name),name);});
test('display label strips path separators, controls and bidi spoofing controls',()=>{assert.equal(fileDisplayName('  guia/\\\u0000\n\u202eabc\u2069.pdf  '),'guiaabc.pdf');assert.equal(fileDisplayName('طلب فحص.pdf'),'طلب فحص.pdf');});
test('length limit leaves complete composed emoji and combining clusters',()=>{assert.equal(fileDisplayName('a'.repeat(118)+'👨🏽‍💻.jpg'),'a'.repeat(118)+'…');assert.equal(fileDisplayName('a'.repeat(118)+'e\u0301.pdf'),'a'.repeat(118)+'…');});
test('untruncated boundary stays exact; oversized display becomes bounded',()=>{assert.equal(fileDisplayName('a'.repeat(120)),'a'.repeat(120));assert.equal(fileDisplayName('a'.repeat(121)),'a'.repeat(119)+'…');});
test('empty, malformed Unicode and excessive metadata use a safe generic label',()=>{for(const name of ['',null,{},'\ud800.pdf','x\udc00','a'.repeat(4097),'👩'+'\u0301'.repeat(200)])assert.equal(fileDisplayName(name),'Arquivo selecionado');});
