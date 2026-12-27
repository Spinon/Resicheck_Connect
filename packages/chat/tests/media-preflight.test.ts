import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {inspectMediaEnvelope} from '../src/media-envelope.ts';import {preflightMedia} from '../src/media-preflight.ts';
const box=(name:string,payload:Uint8Array)=>{const b=Buffer.alloc(payload.length+8);b.writeUInt32BE(b.length);b.write(name,4,4,'ascii');b.set(payload,8);return b;};
const fixture=()=>Buffer.concat([box('ftyp',Buffer.from('isom0000isom')),box('mdat',Buffer.alloc(32,7)),box('moov',Buffer.from([0]))]);
const input=(bytes=fixture())=>({bytes,kind:'audio' as const,sha256:createHash('sha256').update(bytes).digest('hex'),byteLength:bytes.length});
test('bounded envelope with arbitrary fake codec bytes stays quarantined, never accepted',()=>{const r=inspectMediaEnvelope(fixture(),'audio');assert.deepEqual(r,{status:'quarantined',candidateType:'audio/mp4',next:'decoder-required'});assert(!('accepted'in r));});
test('malformed/truncated/implicit/extended/excessive MP4 boxes fail safely',()=>{
  const original=fixture();for(const bytes of [original.subarray(0,-1),Buffer.concat([original,Buffer.from([0])]),Buffer.from('<script>not audio</script>'),Buffer.alloc(0),Buffer.alloc(1048577),Buffer.concat([box('ftyp',Buffer.from('isom0000isom')),...Array.from({length:257},()=>box('free',Buffer.alloc(0))),box('mdat',Buffer.from([1])),box('moov',Buffer.from([1]))])])assert.equal(inspectMediaEnvelope(bytes,'audio').status,'rejected');
  for(const size of [0,1,7,4294967295]){const b=fixture();b.writeUInt32BE(size);assert.equal(inspectMediaEnvelope(b,'audio').status,'rejected');}
  const duplicate=Buffer.concat([original,box('mdat',Buffer.from([1]))]);assert.equal(inspectMediaEnvelope(duplicate,'audio').status,'rejected');
});
test('signature-only image/PDF recognition still requires parser and does not rewrite bytes',()=>{
  const pdf=Buffer.from('%PDF-1.7\nSYNTHETIC INVALID PDF\n%%EOF\n'),copy=Buffer.from(pdf);assert.deepEqual(inspectMediaEnvelope(pdf,'document'),{status:'quarantined',candidateType:'application/pdf',next:'document-parser-required'});assert.deepEqual(pdf,copy);
  assert.equal(inspectMediaEnvelope(Buffer.from('%PDF-1.7\nmissing trailer'),'document').status,'rejected');const jpeg=Buffer.from([255,216,255,0,0,0,0,0,0,0,255,217]);assert.equal(inspectMediaEnvelope(jpeg,'image').status,'quarantined');
  const png=Buffer.alloc(45);png.set([137,80,78,71,13,10,26,10]);png.writeUInt32BE(13,8);png.write('IHDR',12);png.writeUInt32BE(100,16);png.writeUInt32BE(100,20);png.write('IEND',37);assert.equal(inspectMediaEnvelope(png,'image').status,'quarantined');png.writeUInt32BE(100000,16);assert.equal(inspectMediaEnvelope(png,'image').status,'rejected');
});
test('actual worker verifies SHA/size, preserves caller bytes and terminates without releasing media',async()=>{
  const bytes=fixture(),copy=Buffer.from(bytes);const result=await preflightMedia(input(bytes));assert.deepEqual(result,{status:'quarantined',candidateType:'audio/mp4',next:'decoder-required'});assert.deepEqual(bytes,copy);assert.equal(bytes.byteLength,copy.length);
  assert.equal((await preflightMedia({...input(),sha256:'0'.repeat(64)})).status,'rejected');assert.equal((await preflightMedia({...input(),byteLength:1})).status,'rejected');
});
test('worker deadlines and admission bound even valid inputs without a silent accept',async()=>{
  assert.equal((await preflightMedia(input(),1)).status,'unavailable');const a=preflightMedia(input()),b=preflightMedia(input()),c=await preflightMedia(input());assert.equal(c.status,'unavailable');assert((await a).status==='quarantined');assert((await b).status==='quarantined');assert.equal((await preflightMedia(input())).status,'quarantined');
});
test('subarray offsets and malformed worker bytes are inspected rather than surrounding buffers',async()=>{
  const good=fixture(),wrapped=Buffer.concat([Buffer.from('x'),good,Buffer.from('y')]);assert.equal(inspectMediaEnvelope(wrapped.subarray(1,-1),'audio').status,'quarantined');assert.equal((await preflightMedia(input(Buffer.alloc(20,5)))).status,'rejected');
});
