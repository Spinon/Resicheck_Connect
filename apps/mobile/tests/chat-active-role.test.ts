import assert from 'node:assert/strict';
import test from 'node:test';
import {createMembershipRecentBridge} from '../src/membership-recent-bridge.ts';
import type {MemberContext} from '../src/membership-host.ts';

const id = (n:number) => '40000000-0000-4000-8000-' + String(n).padStart(12,'0');
const patient:MemberContext = {kind:'patient', companyId:id(1), companyName:'Clínica Azul', conversationId:id(3)};
const staff:MemberContext = {kind:'staff', companyId:id(2), companyName:'Clínica Sul', conversationId:id(4), clientName:'Pessoa de teste'};

function fixture() {
  let auth = {status:'authenticated' as const,userId:id(9),companyId:null as string|null,companyLoading:false,error:null};
  let members = {stage:'ready' as const,scopeKey:1,context:null as MemberContext|null};
  const listeners = new Set<()=>void>();
  const emit = () => { for (const fn of listeners) fn(); };
  const subscribe = (fn:()=>void) => { listeners.add(fn); return () => {listeners.delete(fn);}; };
  const select = (context:MemberContext|null) => {members = {...members,context}; emit();};
  const lease = {userId:id(9),sessionKey:'synthetic',close(){},openConversation(){
    let active = true;
    return {active:()=>active,close(){active=false;},onClose:()=>()=>{},
      readRecent:async()=>({items:[],hasOlder:false}),history:async()=>({ok:false as const}),
      rpc:async()=>({data:null,error:{code:'42501'}})};
  }};
  const bridge = createMembershipRecentBridge({
    auth:{snapshot:()=>auth,currentLease:()=>lease,subscribe,signOut:async()=>{},
      selectCompany:async(companyId:string)=>{auth={...auth,companyId};emit();return true;}} as never,
    members:{snapshot:()=>members,subscribe,retireConversation:()=>{select(null);return true;},
      reload:async()=>true,updateConversationUnread:()=>false} as never,
    gate:{matches:()=>true,subscribe:()=>()=>{}},createId:()=>id(8),schedule:()=>()=>{},timeoutMs:500
  });
  return {bridge,select};
}

test('chat heading follows the active role and company and clears on leaving',async()=>{
  const {bridge,select}=fixture();
  try {
    select(patient);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(bridge.snapshot().route,'chat');
    assert.deepEqual(bridge.snapshot().heading,{identityKind:'company',title:'Clínica Azul',subtitle:'Cliente · Conversa com a equipe'});
    select(staff);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(bridge.snapshot().route,'chat');
    assert.deepEqual(bridge.snapshot().heading,{identityKind:'person',title:'Pessoa de teste',subtitle:'Clientes · Funcionário · Clínica Sul'});
    select({...staff,attendantRole:'manager',conversationId:id(6)});
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(bridge.snapshot().heading,{identityKind:'person',title:'Pessoa de teste',subtitle:'Clientes · Gestor · Clínica Sul'});
    select(null);
    assert.equal(bridge.snapshot().heading,null);
    assert.equal(bridge.snapshot().host,null);
  } finally { bridge.dispose(); }
});
