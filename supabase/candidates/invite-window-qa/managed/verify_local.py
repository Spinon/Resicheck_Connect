"""Offline integration hook. All HTTP requests use local GoTrue/PostgREST, no JWT fabrication."""
import base64
import hashlib
import json
from pathlib import Path
import secrets
import socket
import time
from urllib.error import HTTPError
from urllib.request import Request
from uuid import UUID, uuid4

ROOT = Path(__file__).parent
USERS = dict(manager='gestor',staff='ana',patient='cliente',outside='lia')


def session(token):
    claims = json.loads(base64.urlsafe_b64decode(token.split('.')[1]+'==='))
    return str(UUID(claims['session_id']))


def run(q,post,confirm,opener,owner):
    if not __debug__ or [n for _,n in socket.if_nameindex()]!=['lo']:
        raise RuntimeError('Disconnected lab required')
    assert q('select count(*) from auth.users')=='0'
    q((ROOT/'parity.LOCAL.sql').read_text())
    def baseline():
        return q("""select jsonb_object_agg(n.nspname||'.'||p.proname,jsonb_build_array(
          md5(replace(p.prosrc,chr(13),'')),p.proowner,p.proacl)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname in ('public','private') and
          (proname like '%membership_secret_link%' or proname like 'membership_link_%')""")

    pins = baseline()
    assert {k:v[0] for k,v in json.loads(pins).items()}==json.loads((ROOT.parent/'pins.json').read_text())
    assert owner((ROOT/'preflight.READONLY.sql').read_text()).split('|')==['t']*9
    owner((ROOT/'install.CANDIDATE.sql').read_text())
    def report():
        return list(map(int,owner((ROOT/'status.READONLY.sql').read_text()).split('|')))
    assert report()==[0,0,0,0,0,0,2,1,0]
    assert baseline()==pins
    print('install, v1 bodies/owners/ACL unchanged',flush=True)
    run_id,company,other = (str(uuid4()) for _ in range(3))
    credentials,ids,live,roster = {},{},{},[]
    for role,name in USERS.items():
        email=name+'@example.invalid'
        credentials[role]=dict(email=email,password='Aa1!'+secrets.token_hex(18))
        response=post(9999,'signup?redirect_to=https%3A%2F%2Fconnect.resicheck.com.br%2F',credentials[role])
        ids[role]=str(UUID(response['id']))
        if role!='outside':
            roster.append(dict(who=role,actor=ids[role],digest=hashlib.sha256(email.encode()).hexdigest()))
    owner(f"select connect_invite_qa.capture('{run_id}','{company}','{json.dumps(roster)}')")
    assert q('select count(*) from auth.users where email_confirmed_at is not null')=='0'
    def login(role):
        return post(9999,'token?grant_type=password',credentials[role])['access_token']
    for role,name in USERS.items():
        confirm(name)
        live[role]=login(role)
        post(3000,'rpc/register_profile',dict(p_request=str(uuid4()),p_name='Pessoa '+name,p_cpf=''),live[role])
    assert owner("""select count(distinct u.id) from auth.users u join auth.sessions s on s.user_id=u.id
        join auth.mfa_amr_claims a on a.session_id=s.id where a.authentication_method='otp'
        and s.created_at>=u.email_confirmed_at""")=='4'
    print('4 signup, local SMTP /verify returns, login and profiles',flush=True)
    q(f"""begin;
      insert into public.companies(id,name) values('{company}','Connect QA {run_id}'),('{other}','Other fixture');
      insert into private.company_controls(company_id,state) values('{company}','active'),('{other}','active');
      insert into public.memberships(company_id,user_id,role,state) values
        ('{company}','{ids["manager"]}','manager','active'),('{other}','{ids["outside"]}','manager','active');
      commit;""")
    def arm(seconds=60):
        ticket=str(uuid4())
        pairs=[dict(who=r,actor=ids[r],sid=session(live[r])) for r in ('manager','staff','patient')]
        owner(f"select connect_invite_qa.arm('{run_id}','{ticket}','{json.dumps(pairs)}',{seconds})")
        return ticket
    def close(t):
        owner(f"select connect_invite_qa.close_window('{t}')")
    def call(name,data,role,denied=False,token=None):
        request=Request('http://127.0.0.1:3000/rpc/qa286_'+name,json.dumps(data).encode(),
            {'Content-Type':'application/json','Authorization':'Bearer '+(token or live[role])})
        try:
            with opener.open(request,timeout=6) as resp:
                assert not denied and resp.status==200
                return json.load(resp)
        except HTTPError as e:
            code=json.load(e).get('code')
            if not denied or (e.code,code)!=(400,'P0001'):
                print('unexpected RPC',name,e.code,code,flush=True)
                raise RuntimeError('RPC') from None
    def pair(kind='staff'):
        link=str(uuid4())
        secret=secrets.token_hex(32)
        return (dict(p_request=link,p_company=company,p_kind=kind,p_token=secret,p_ttl_seconds=86400),
                dict(p_invite=link,p_expected_company=company,p_kind=kind,p_token=secret))

    def state():
        return q("""select (select count(*) from public.memberships),
          (select count(*) from public.conversations),(select count(*) from private.staff_invitations),
          (select count(*) from connect_invite_qa.links where used is not null),
          (select count(*) from connect_invite_qa.events where action='accepted'),
          (select count(*) from private.membership_link_policy_v1 where enabled)""")
    def both_denied():
        call('issue',issue,'manager',True)
        call('issue',pair()[0],'manager',True)
        call('accept',accept,'staff',True)
        assert state()=='2|0|0|0|0|0'
    issue,accept=pair()
    both_denied()
    t=arm(3)
    assert call('issue',issue,'manager')['state']=='ready'
    # Each owner command ends its database connection. No timer or close command.
    time.sleep(3.3)
    both_denied()
    assert owner(f"select revoked is null and not connect_invite_qa.live(id) from connect_invite_qa.windows where id='{t}'")=='t'
    assert report()[:3]==[0,1,0]
    close(t)
    print('server TTL closed without executor',flush=True)
    t=arm()
    issue,accept=pair()
    assert call('issue',issue,'manager')['state']=='ready'
    close(t)
    both_denied()
    assert report()[:3]==[0,0,0]
    print('early revocation denied both',flush=True)
    t=arm()
    call('accept',accept,'staff',True)
    issue,accept=pair()
    assert call('issue',issue,'manager')['state']=='ready'
    for role in ['outside','patient']:
        call('issue',issue,role,True)
        call('accept',accept,role,True)
    call('issue',dict(issue,p_company=other),'manager',True)
    call('accept',dict(accept,p_expected_company=other),'staff',True)
    call('issue',dict(issue,p_kind='patient'),'manager',True)
    call('accept',dict(accept,p_kind='patient'),'staff',True)
    call('issue',issue,'manager',True,login('manager'))
    call('accept',accept,'staff',True,login('staff'))
    call('accept',dict(accept,p_token=secrets.token_hex(32)),'staff',True)
    assert state()=='2|0|0|0|0|0'
    print('other role, recipient, session, company, old window and wrong secret refused',flush=True)
    req=Request('http://127.0.0.1:9999/logout?scope=local',b'{}',
        {'Authorization':'Bearer '+live['staff'],'Content-Type':'application/json'})
    with opener.open(req,timeout=5) as response:
        assert response.status in (200,204)
    assert q(f"select count(*) from auth.sessions where id='{session(live['staff'])}'")=='0'
    both_denied()
    close(t)
    live['staff']=login('staff')
    print('real Auth logout invalidated the bound session',flush=True)
    t=arm()
    for role,target,kind in [('manager','staff','staff'),('staff','patient','patient')]:
        issue,accept=pair(kind)
        result=call('issue',issue,role)
        assert result['state']=='ready' and result==call('issue',issue,role)
        assert result['inviteId']==issue['p_request'] and result['companyId']==company
        call('accept',accept,'outside',True)
        receipt=call('accept',accept,target)
        assert receipt['state']=='active' and bool(receipt['conversationId'])==(kind=='patient')
        call('accept',accept,target,True)
    assert state()=='4|1|1|2|2|0' and baseline()==pins
    print('two single-use acceptances, three roles, one unrelated manager, one chat',flush=True)
    owner((ROOT/'rollback.CANDIDATE.sql').read_text())
    assert state()=='4|1|1|2|2|0' and baseline()==pins
    assert owner("""select not exists(select from pg_proc where proname in ('qa286_issue','qa286_accept'))
       and not has_schema_privilege('authenticated','connect_invite_qa','usage')
       and not exists(select from connect_invite_qa.windows where revoked is null)
       and exists(select from connect_invite_qa.events where action='rollback')""")=='t'
    assert report()[:5]==[0,0,0,2,2] and report()[6:]==[0,0,0]
    assert q("select count(*) from public.memberships where company_id='"+other+"' and user_id='"+ids['outside']+"' and role='manager' and state='active'")=='1'
    print('rollback: original functions, flags, memberships, staff receipt, chat, audit preserved',flush=True)
