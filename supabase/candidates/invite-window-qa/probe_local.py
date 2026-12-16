"""Hook for the disconnected Web lab; tokens and link material stay in memory."""
import base64
import json
import secrets
from urllib.request import Request
from urllib.error import HTTPError
from uuid import uuid4


def require(ok):
    if not ok:
        raise RuntimeError('local check failed')


def session(token):
    data = json.loads(base64.urlsafe_b64decode(token.split('.')[1] + '==='))
    return data['sub'], data['session_id']


def probe(opener, args, token, accept=False, profile=True):
    action = 'accept' if accept else 'issue'
    headers = {'Content-Type':'application/json', 'Authorization':'Bearer '+token}
    if profile:
        headers['Content-Profile'] = 'qa286'
    req = Request('http://127.0.0.1:3000/rpc/'+action+'_membership_secret_link_v1',
                  json.dumps(args).encode(), headers)
    try:
        with opener.open(req, timeout=4) as r:
            return r.status
    except HTTPError as err:
        return err.code, json.load(err).get('code')


def prepare(window, current, reserved, seconds=65):
    q = window.query
    manager = session(current['gestor'])
    roster = dict(manager=manager, staff=session(current['ana']), patient=session(current['cliente']))
    company, proof = str(uuid4()), str(uuid4())
    q(f"""begin;
      insert into public.companies(id,name,address,phone)
        values('{company}','Oficina Jornada','Rua Teste','0000000000');
      insert into private.company_controls(company_id,state) values('{company}','active');
      insert into public.memberships(company_id,user_id,role,state)
        select '{company}',id,'manager','active' from auth.users where email='gestor@example.invalid';
      commit;""")
    args = (proof, company, roster, reserved, seconds)
    # Exercise a fully staged rollback before committing the real lab admission.
    window.arm(*args, rollback=True)
    wrong = dict(roster, staff=roster['patient'], patient=roster['staff'])
    try:
        window.arm(proof, company, wrong, reserved, seconds, rollback=True)
    except RuntimeError:
        require(q("select to_regclass('qa286.receipt') is null") == 't')
    else:
        raise RuntimeError('unexpected admission')
    window.arm(*args)
    require(q("select qa286.ready() and (select count(*) from qa286.actors)=3") == 't')
    return company


def denials(window, opener, current, company, second):
    q = window.query
    args = dict(p_request=str(uuid4()), p_company=company, p_kind='staff',
                p_token=secrets.token_hex(32), p_ttl_seconds=3600)
    manager = current['gestor']
    require(session(manager)[0] == session(second)[0] and session(manager)[1] != session(second)[1])
    denied = (400,'P0001')
    require(probe(opener,args,second) == denied)
    require(probe(opener,dict(args,p_company=str(uuid4())),manager) == denied)
    require(probe(opener,dict(args,p_kind='patient'),manager) == denied)
    require(probe(opener,args,current['cliente']) == denied)
    require(probe(opener,args,manager,profile=False) == (403,'42501'))
    require(q("select count(*) from private.membership_secret_links_v1") == '0')


def verify_end(window, opener, current, original):
    q = window.query
    require(q("select count(*) from private.membership_secret_links_v1 where consumed_by is not null") == '2')
    require(q("select count(*) from public.conversations") == '1')
    require(q("select count(*) from public.memberships where state='active'") == '3')
    require(q("select count(*) from private.membership_link_events_v1") == '4')
    require(q("select qa286.ready()") == 't')
    require(probe(opener, original, current['gestor']) == 200)  # same request, no new invitation
    require(window.closed.wait(timeout=115))
    require(q("select closed >= deadline from qa286.receipt") == 't')
    require(probe(opener,original,current['gestor']) in [(403,'42501'),(404,'PGRST202')])
    require(q("select count(*) from private.membership_link_events_v1") == '4')
    require(q("select count(*) from public.conversations") == '1')
    require(q("select count(*) from public.memberships") == '3')
