# Hooks for the disposable APP-286 stack. Real password sessions via GoTrue.
from uuid import UUID

def run(query, rpc):
    assert query("select count(*) from auth.users where email like '%@example.invalid'")=='6'
    assert query("select count(*) from auth.users")=='6'
    users={n:str(UUID(query(f"select id from auth.users where email='{n}@example.invalid'"))) for n in ('gestor','ana','bruno','cliente','caio','davi')}
    a,b=[str(UUID(query(f"select id from public.companies where name='{name}'"))) for name in ('Norte','Sul')]
    def denied(user,op,**args):
        assert rpc(user,dict(action=op,**args),True) is None
    def ok(user,op,**args):
        return rpc(user,dict(action=op,**args),False)
    def locked():
        assert ok('gestor','review')=={'error':'transfer'}
        assert query("select count(*) from account_exit.closed")=='0'
        assert query("select count(*) from public.memberships where role='manager' and state='active'")=='2'
    def propose():
        item=ok('gestor','offer',company=a,target=users['ana'],method='link')
        return dict(id=ok('ana','link',token=item['token'])['id'],token=item['token'])
    locked()
    assert not ok('davi','menu')['admin']
    denied('davi','review',target=users['cliente'],reason='Sem segundo fator')
    denied('bruno','review',target=users['cliente'],reason='Sem autorização')
    denied('caio','review')
    denied('ana','people',company=b,name='')
    assert [x['id'] for x in ok('gestor','people',company=a,name='')['people']]==[users['ana']]
    for company,user in [(a,'bruno'),(b,'cliente'),(a,'gestor')]:
        denied('gestor','offer',company=company,target=users[user],method='list')
    offer=propose()
    locked()
    denied('bruno','link',token=offer['token'])
    denied('bruno','accept',**offer)
    denied('ana','accept',id=offer['id'])
    denied('ana','accept',id=offer['id'],token='0'*64)
    ok('ana','decline',**offer)
    denied('ana','accept',**offer)
    locked()
    offer=propose()
    ok('gestor','withdraw',id=offer['id'])
    denied('ana','accept',**offer)
    locked()
    offer=propose()
    query("update account_exit.offers set expires=now()-interval '1 second' where state='pending'")
    denied('ana','accept',**offer)
    locked()
    offer=propose()
    for state in ('revoked','active'):
        query(f"update public.memberships set state='{state}' where user_id='{users['ana']}' and role='staff'")
        denied('ana','accept',**offer)
    locked()
    offer=propose()
    query(f"insert into moderation.denials values('{users['ana']}')")
    denied('ana','accept',**offer)
    query(f"delete from moderation.denials where subject='{users['ana']}'")
    ok('gestor','withdraw',id=offer['id'])
    locked()
    review=ok('cliente','review')['review']
    denied('cliente','confirm',review=review,phrase='EXCLUIR')
    denied('ana','confirm',review=review,phrase='EXCLUIR MINHA CONTA')
    query("update account_exit.reviews set expires=now()-interval '1 second'")
    denied('cliente','confirm',review=review,phrase='EXCLUIR MINHA CONTA')
    review=ok('cliente','review')['review']
    query(f"insert into public.memberships(company_id,user_id,role,state) values('{a}','{users['cliente']}','manager','active')")
    assert ok('cliente','confirm',review=review,phrase='EXCLUIR MINHA CONTA')=={'error':'transfer'}
    query(f"update public.memberships set state='revoked' where user_id='{users['cliente']}' and role='manager'")
    locked()
    return 'PASS: scopes, role, technical, aal1, decline, withdrawal, expiry, re-admission, suspension, review and new obligations'
