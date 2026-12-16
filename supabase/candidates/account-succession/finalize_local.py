# Isolated service runner, not part of the client or a hosted migration.
from uuid import UUID
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args): return None

def finish(query, local_admin, isolated):
    if not isolated: raise RuntimeError('requires disposable Auth')
    pending = query('''select c.subject from account_exit.closed c
      join account_exit.principals p on p.id=c.subject and p.kind='human'
      join private.accounts a on a.user_id=c.subject and a.state='suspended'
      join auth.users u on u.id=c.subject
      where c.auth_completed is null and exists (select from account_exit.events e
         where e.subject=c.subject and e.action in ('self-delete','admin-delete'))
      and not exists(select from public.memberships m where m.user_id=c.subject and m.state<>'revoked')
      and not exists(select from private.platform_grants g where g.user_id=c.subject)
      and (u.deleted_at is not null or u.email like '%@example.invalid')''')
    for row in pending.splitlines():
        uid = str(UUID(row))
        check = f"select deleted_at is not null from auth.users where id='{uid}'"
        if query(check)=='f':
            req=Request('http://127.0.0.1:9999/admin/users/'+uid,method='DELETE',
                data=b'{"should_soft_delete":true}',
                headers={'Content-Type':'application/json','Authorization':'Bearer '+local_admin})
            with build_opener(ProxyHandler({}),NoRedirect()).open(req,timeout=5) as resp:
                if resp.status not in (200,204): raise RuntimeError('Auth pending')
        if query(check)!='t': raise RuntimeError('Auth result unconfirmed')
        query(f"update account_exit.closed set auth_completed=clock_timestamp() where subject='{uid}' and auth_completed is null")
