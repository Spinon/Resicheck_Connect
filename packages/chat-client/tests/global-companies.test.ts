import test from 'node:test';
import assert from 'node:assert/strict';
import { createMembershipAdminAdapter } from '../src/membership-admin.ts';

const id = (n:number) => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row = (n:number) => ({companyId:id(n), name:'Empresa '+n, actions:['activate']});
const first = Array.from({length:50}, (_,index)=>row(index+1));

for (const revoked of [false,true]) {
  test(revoked?'revogação entre páginas descarta empresas anteriores':'operador vê empresas além da primeira página',async()=>{
    const calls:unknown[]=[];
    const adapter=createMembershipAdminAdapter({userId:id(100),now:Date.now,current:()=>true,
      rpc:async command=>{
        calls.push(command.params);
        if (calls.length===1) return {data:{companies:first,next:id(50)},error:null};
        if (revoked) return {data:null,error:{code:'UNAVAILABLE'}};
        return {data:{companies:[row(51)]},error:null};
      }});
    const result=await adapter.companies(new AbortController().signal);
    assert.deepEqual(calls,[{}, {p_after:id(50)}]);
    if (revoked) assert.deepEqual(result,{ok:false,uncertain:false});
    else {
      assert.ok(result.ok);
      assert.deepEqual(result.value.map(c=>c.companyId),[...first,row(51)].map(c=>c.companyId));
    }
    adapter.close();
  });
}
