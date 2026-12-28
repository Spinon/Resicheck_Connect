import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {END_IMAGE_ROWS,endWithinOneScreen,visibleConversationImages} from '../src/visible-conversation-images.ts';

const require=createRequire(import.meta.url),web=require.resolve('react-native-web/package.json').replace('package.json','dist/cjs/vendor/react-native/');
const ViewabilityHelper=require(web+'ViewabilityHelper/index.js');
const row=(n:number,kind:'image'|'text'='image')=>({key:'message:'+n,message:{id:'m'+n,kind},pending:null,receipt:null}) as never;
const keys=(...n:number[])=>new Set(n.map(x=>'message:'+x));

test('a just-sent photo at the end loads although the list kept a stale position above it',()=>{
 // Measured in Chromium: row 22 moved down, but the list still holds its old offset.
 const frames=[[2798,220],[3022,280],[3306,258],[3068,118],[3690,118]].map(([offset,length],index)=>({offset,length,index,inLayout:true}));
 const helper=new ViewabilityHelper({itemVisiblePercentThreshold:1,minimumViewTime:0});
 const rows=[20,21,22,23,24].map(n=>row(n)),props={data:rows,getItemCount:()=>rows.length};
 const seen=helper.computeViewableItems(props,3289,555,(index:number)=>frames[index]) as number[];
 const reported=new Set(seen.map(index=>'message:'+[20,21,22,23,24][index]));
 assert.equal(reported.has('message:24'),false,'the list itself still misses the new photo');
 assert.equal(visibleConversationImages(rows,reported,true).has('m24'),true);
});
test('away from the end only the reported span loads, without holes or text rows',()=>{
 const rows=[row(1),row(2),row(3,'text'),row(4),row(5),row(6)];
 assert.deepEqual([...visibleConversationImages(rows,keys(2,5),false)],['m2','m4','m5']);
 assert.deepEqual([...visibleConversationImages(rows,new Set(),false)],[]);
});
test('the end adds a bounded number of rows',()=>{
 const rows=Array.from({length:100},(_,n)=>row(n));
 const ids=visibleConversationImages(rows,keys(3,4),true);
 assert.equal(ids.size,2+END_IMAGE_ROWS);assert.equal(ids.has('m99'),true);assert.equal(ids.has('m50'),false);
});
test('the end counts up to one screen away and never without real sizes',()=>{
 assert.equal(endWithinOneScreen({offset:3289,height:555,contentHeight:3844}),true);
 assert.equal(endWithinOneScreen({offset:2734,height:555,contentHeight:3844}),true);
 assert.equal(endWithinOneScreen({offset:2733,height:555,contentHeight:3844}),false);
 assert.equal(endWithinOneScreen({offset:0,height:0,contentHeight:0}),false);
});
