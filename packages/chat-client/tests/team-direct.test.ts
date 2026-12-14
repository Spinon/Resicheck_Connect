import test from 'node:test';
import assert from 'node:assert/strict';
import {membershipPayload} from '../src/membership-directory.ts';
import {teamParams,decodeTeam,type TeamQuery} from '../src/team-direct.ts';
import {decodeRecentInbox} from '../src/recent-inbox.ts';
const id=(n:number)=>'00500000-0000-4000-8000-'+String(n).padStart(12,'0');
const company=id(1),peer=id(2),conversation=id(3);
function command(query:TeamQuery){
 return membershipPayload({name:'connect_team_v1',params:teamParams(query)});
}
test('team RPC accepts only the intended shape for each company and action',()=>{
 const send={action:'send' as const,company,peer,body:'Olá',client:id(8)};
 assert.deepEqual(command(send).params,teamParams(send));
 for(const query of [{...send,client:undefined},{...send,body:' '},{...send,body:'x'.repeat(2001)},
   {...send,action:'read' as const},{company,action:'people' as const,peer}])assert.throws(()=>command(query));
 const read={action:'read' as const,company,peer};
 const reply={company,peer,name:'Ana',items:[{mine:true,body:'Oi',seq:'1',at:new Date().toISOString()}]};
 assert.equal(decodeTeam(read,reply).type,'thread');
 assert.throws(()=>decodeTeam(read,{...reply,peer:id(9)}));
 assert.throws(()=>decodeTeam(read,{...reply,company:id(9)}));
});
test('attribution only for requested messages in the same conversation',()=>{
 const query={company,conversation,ids:id(7),action:'authors' as const};
 const reply={company,conversation,items:[{id:id(7),name:'Ana'}]};
 const result=decodeTeam(query,reply);
 assert.equal(result.type,'authors');
 assert.equal(result.names.get(id(7)),'Ana');
 assert.equal(result.names.get(id(8)),undefined);
 assert.equal(result.verified.size,0);
 for(const flag of [true,false,1,'true']){
   const tagged=decodeTeam(query,{...reply,items:[{...reply.items[0],verified:flag}]});
   assert.equal(tagged.type,'authors');
   assert.equal(tagged.verified.has(id(7)),flag===true);
 }
 assert.throws(()=>decodeTeam({...query,conversation:id(5)},reply));
 assert.throws(()=>decodeTeam({...query,ids:id(8)},reply));
});
test('no replies is different from a missing legacy summary or a shared lead',()=>{
 const read=(extra:Record<string,unknown>)=>decodeRecentInbox({items:[{company_id:company,
 conversation_id:conversation,patient_id:id(4),display_name:'Cliente',last_message:null,...extra}],
 has_more:false,next_cursor:null},company,null).items[0];
 assert.equal(read({}).staffNoReply,undefined);
 assert.equal(read({staff_no_reply:true}).staffNoReply,true);
 const tied=read({staff_summary:{principal:null,count:2,last:'Bruno',leaders:['Ana','Bruno'],tied:2}});
 assert.equal(tied.staffSummary?.principal,null);
 assert.deepEqual(tied.staffSummary?.leaders,['Ana','Bruno']);
 assert.equal(tied.staffSummary?.last,'Bruno');
});
