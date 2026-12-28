import test from 'node:test';
import assert from 'node:assert/strict';
import {createEndReader,createRecentArrivalIntent,nearRecentEnd} from '../src/recent-arrival-intent.ts';
const at=(offset:number,height:number,contentHeight:number)=>({offset,height,contentHeight});

test('a photo sent from the end is followed although its composer took part of the screen',()=>{
 const owner={},reader=createEndReader(),arrival=createRecentArrivalIntent();
 const send=(m:ReturnType<typeof at>,messages:{id:string;sequence:number}[],nearEnd:boolean)=>arrival.observe({owner,ready:true,older:false,messages,pendingId:null,nearEnd,moving:false});
 assert.equal(send(at(3000,555,3555),[{id:'a',sequence:1}],reader.observe(owner,at(3000,555,3555))),'entry');
 const open=at(3000,280,3555);
 assert.equal(nearRecentEnd(open),false,'the open composer alone looks like leaving the end');
 assert.equal(send(open,[{id:'a',sequence:1},{id:'b',sequence:2}],reader.observe(owner,open)),'arrival');
});
test('someone reading old messages is never taken to the end',()=>{
 const owner={},reader=createEndReader();
 assert.equal(reader.observe(owner,at(3000,555,3555)),true);
 assert.equal(reader.observe(owner,at(1200,555,3555)),false);
 // An older page above raises the offset past the previous end.
 assert.equal(reader.observe(owner,at(4200,555,6555)),false);
 assert.equal(reader.observe(owner,at(6000,555,6555)),true);
});
test('leaving the end while the composer is open counts, and another conversation starts anew',()=>{
 const owner={},reader=createEndReader();
 reader.observe(owner,at(3000,555,3555));
 assert.equal(reader.observe(owner,at(3000,280,3555)),true);
 assert.equal(reader.observe(owner,at(2880,280,3555)),false);
 reader.observe(owner,at(3275,280,3555));
 assert.equal(reader.observe({},at(3000,280,3555)),false);
});
test('photos above that shrink for a moment do not claim someone reading old messages',()=>{
 const owner={},reader=createEndReader();
 reader.observe(owner,at(3750,555,4305));
 assert.equal(reader.observe(owner,at(3375,555,4305)),false);
 reader.observe(owner,at(3375,555,3930));
 assert.equal(reader.observe(owner,at(3375,555,4305)),false);
 assert.equal(reader.observe(owner,at(3750,555,4305)),true);
 assert.equal(reader.observe(owner,at(3750,280,4305)),true);
});
test('going up after going further down counts as leaving, even above the old end',()=>{
 const reader=createEndReader(),owner={};
 assert.equal(reader.observe(owner,{offset:3000,height:555,contentHeight:3555}),true);
 assert.equal(reader.observe(owner,{offset:3000,height:280,contentHeight:3555}),true,'composer opens');
 assert.equal(reader.observe(owner,{offset:3100,height:280,contentHeight:3555}),true,'reader follows the end down');
 assert.equal(reader.observe(owner,{offset:3000,height:280,contentHeight:3555}),false,'reader goes back up');
});
test('a browser that pulls the scroll back while photos resize does not count as leaving',()=>{
 const reader=createEndReader(),owner={};
 assert.equal(reader.observe(owner,at(3556,580,4136)),true);
 reader.observe(owner,at(3556,580,3996));
 reader.observe(owner,at(3556,580,4136));
 assert.equal(reader.observe(owner,at(3416,580,4136)),true,'3416 is the end of the shorter content');
 assert.equal(reader.observe(owner,at(3416,156,4136)),true,'composer opens');
 assert.equal(reader.observe(owner,at(3300,156,4136)),false,'the reader goes up');
});
test('going up while photos resize still counts as leaving',()=>{
 const reader=createEndReader(),owner={};
 reader.observe(owner,at(3556,580,4136));
 reader.observe(owner,at(3556,580,3996));
 reader.observe(owner,at(3556,580,4136));
 assert.equal(reader.observe(owner,at(3380,580,4136)),false);
});
