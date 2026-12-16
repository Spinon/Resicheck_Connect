import assert from 'node:assert/strict';
import test from 'node:test';
import {connectedTabs, activeConnectedTab} from '../src/connected-tabs.ts';
import {soleTeamMember,staffInboxShortcut} from '../src/connected-navigation.ts';
import {ownChatMembership} from '../src/own-chat-membership.ts';

const a='40000000-0000-4000-8000-000000000001';
const b='40000000-0000-4000-8000-000000000002';
const customer={companyId:a,role:'patient',state:'active',name:'Norte',address:'',phone:'',conversationId:b} as const;
const ready={busy:false,memberCursor:null};
for(const role of ['manager','staff'] as const) {
  test(role+' keeps separate destinations and no self service',()=>{
    const member={...customer,role,conversationId:null};
    assert.deepEqual(connectedTabs([member]).map(x=>x.label),['Empresas','Clientes','Equipe','Conta']);
    assert.equal(soleTeamMember({...ready,members:[member]}),member);
    assert.equal(staffInboxShortcut([member],null,true),a);
    assert.equal(ownChatMembership([customer,member],a,null),undefined);
    assert.equal(ownChatMembership([customer,{...member,companyId:b}],a,null),customer);
    for(const state of ['pending','revoked'] as const) {
      const invalid={...member,state};
      assert.deepEqual(connectedTabs([invalid]).map(x=>x.label),['Empresas','Conta']);
      assert.equal(soleTeamMember({...ready,members:[invalid]}),null);
      assert.equal(staffInboxShortcut([invalid],a,true),null);
    }
  });
}
test('separate selection for multiple companies, partial directory and active destinations',()=>{
  const manager={...customer,role:'manager',conversationId:null} as const;
  const members=[manager,{...manager,companyId:b,role:'staff'}];
  assert.equal(soleTeamMember({...ready,members}),null);
  assert.equal(soleTeamMember({...ready,memberCursor:{},members:[manager]}),null);
  assert.equal(staffInboxShortcut(members,null,true),null);
  assert.equal(staffInboxShortcut(members,b,true),b);
  assert.equal(staffInboxShortcut(members,b,false),null);
  assert.deepEqual(connectedTabs([customer]).map(x=>x.label),['Empresas','Conversas','Conta']);
  assert.equal(activeConnectedTab('inbox'),'conversations');
  assert.equal(activeConnectedTab('team'),'teams');
});
