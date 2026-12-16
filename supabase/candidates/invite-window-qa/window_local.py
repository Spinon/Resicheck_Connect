"""Local-only fixture for the two invitation RPCs. No hosted adapter."""
from pathlib import Path
from uuid import UUID
import json
import os
import socket
import threading

HERE = Path(__file__).resolve().parent
OPS = ('issue_membership_secret_link_v1', 'accept_membership_secret_link_v1')
PINS = json.loads((HERE/'pins.json').read_text())
CATALOG = """select jsonb_object_agg(n.nspname||'.'||p.proname,
 md5(replace(p.prosrc,chr(13),''))) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','private') and
 (proname like '%membership_secret_link%' or proname like 'membership_link_%')"""


def require(ok):
    if not ok:
        raise ValueError('QA window refused')


def once(body, key, value):
    require(body.count(key) == 1)
    return body.replace(key, value)


def clone(definition, name):
    # Independent lab admission instead of an enabled global policy. Keep the
    # original row locks, quotas, expiry, token, issuer and membership checks.
    issuing = name == OPS[0]
    args = 'p_company,p_kind,true,p_request' if issuing else 'p_expected_company,p_kind,false,p_invite'
    check = ' perform qa286.authorize(' + args + ');'
    ddl = once(definition, 'FUNCTION private.' + name, 'FUNCTION qa286.' + name)
    ddl = once(ddl, '\nbegin\n', '\nbegin\n' + check + '\n')
    ddl = once(ddl, '\n return ', '\n' + check + '\n return ')
    if issuing:
        ddl = once(ddl, 'if not cfg.enabled then', 'if cfg.enabled then')
    else:
        ddl = once(ddl, 'where kind=v.kind and enabled for share',
                   'where kind=v.kind and not enabled for share')
    return ddl + ';'


CLOSE = """
begin;
update qa286.receipt set closed=clock_timestamp() where closed is null;
revoke usage on schema qa286 from authenticated;
revoke execute on all functions in schema qa286 from authenticated;
notify pgrst,'reload schema';
commit;
"""


class Window:
    def __init__(self, sql, docker, db):
        require(os.environ.get('WSL_DISTRO_NAME') == 'ResiCheck-APP271-QA')
        require([n for _, n in socket.if_nameindex()] == ['lo'])
        require(db.startswith('app266-') and db.endswith('-db'))
        require(docker('inspect', '--format', '{{.HostConfig.NetworkMode}}:{{index .Config.Labels "app266.owner"}}', db) == 'none:' + db[:-3])
        self.query = lambda q: sql(db, q)
        self.timer = None
        self.closed = threading.Event()

    def arm(self, proof, company, roster, reserved, seconds, rollback=False):
        require(self.timer is None and type(seconds) is int and 1 <= seconds <= 600)
        require(set(roster) == {'manager', 'staff', 'patient'})
        require(reserved['reservedUserIds'] and UUID(company) != UUID(reserved['companyId']))
        excluded = set(map(UUID, reserved['reservedUserIds']))
        values = []
        ids = [UUID(proof), UUID(company)]
        for role, pair in roster.items():
            uid, sid = map(UUID, pair)
            require(uid not in excluded)
            ids.extend([uid,sid])
            values.append(f"('{role}','{uid}'::uuid,'{sid}'::uuid)")
        require(len(set(ids)) == 8 and all(i.version == 4 for i in ids))
        q = self.query
        require(json.loads(q(CATALOG)) == PINS)
        statements = ["begin; set local lock_timeout='3s';", (HERE/'window.LOCAL.sql').read_text(),
          f"""insert into qa286.actors select v.*,u.created_at from (values {','.join(values)})
          v(who,actor,sid) join auth.users u on u.id=v.actor;
          insert into qa286.receipt(proof,company,started,deadline)
          select '{UUID(proof)}','{UUID(company)}',t,t+make_interval(secs=>{seconds}) from (select clock_timestamp() t) x;
          do $$begin
            if not qa286.ready() or (select count(*) from public.memberships)<>1
              or exists(select from public.conversations)
              or exists(select from private.membership_secret_links_v1)
              or not exists(select from pg_roles where rolname='membership_link_runtime'
                and not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolinherit))
              or ({CATALOG}) is distinct from '{json.dumps(PINS)}'::jsonb
            then raise exception 'QA admission refused';end if;
          end$$;
          grant create on schema qa286 to membership_link_runtime;
          set local role membership_link_runtime;"""]
        for name in OPS:
            ddl = q(f"""select pg_get_functiondef(oid) from pg_proc where proname='{name}'
              and pronamespace='private'::regnamespace and prosecdef
              and proowner='membership_link_runtime'::regrole""")
            statements.append(clone(ddl, name))
        statements += ["""reset role;
          revoke create on schema qa286 from membership_link_runtime;
          revoke all on all functions in schema qa286 from public,anon,authenticated;
          grant usage on schema qa286 to authenticated;
          grant execute on function qa286.issue_membership_secret_link_v1(uuid,uuid,text,text,integer),
            qa286.accept_membership_secret_link_v1(uuid,text,uuid,text) to authenticated;
          notify pgrst,'reload schema';""", 'rollback;' if rollback else 'commit;']
        q('\n'.join(statements))
        if rollback:
            require(q("select to_regclass('qa286.receipt') is null") == 't')
            return
        try:
            delay = float(q("select extract(epoch from deadline-clock_timestamp()) from qa286.receipt"))
            self.timer = threading.Timer(max(0, delay), self.close)
            self.timer.start()
        except BaseException:
            self.close()
            raise

    def close(self):
        if self.timer:
            self.timer.cancel()
        self.query(CLOSE)
        require(json.loads(self.query(CATALOG)) == PINS)
        require(self.query("""select closed is not null and not has_schema_privilege('authenticated','qa286','usage')
          and not exists(select from pg_proc where pronamespace='qa286'::regnamespace
            and (has_function_privilege('authenticated',oid,'execute') or has_function_privilege('anon',oid,'execute')))
          and not exists(select from private.membership_link_policy_v1 where enabled)
          from qa286.receipt""") == 't')
        self.closed.set()
