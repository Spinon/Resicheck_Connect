from pathlib import Path
from uuid import UUID, uuid4
import os
import re

def prepare(q):
    assert q("select count(*) from auth.users where email like '%@example.invalid'")=='3'
    root=Path(os.environ['CONNECT_TEAM_SOURCE'])/'supabase/candidates'
    def section(path,signature):
        content=(root/path).read_text()
        start=content.lower().index(signature)
        return content[start:content.index('$$;',start)+3]
    parts=[
        section('audio-company-pilot/install.CANDIDATE.sql','create function private.audio_pilot_allowed('),
        section('audio-company-pilot/install.CANDIDATE.sql','create or replace function private.audio_message_resolve('),
        section('audio-scoped-storage/install.LOCAL-REHEARSAL.sql','create function private.audio_catalog_resolve_read('),
        section('image-message/footer.LOCAL.sql','create function private.image_message_resolve(')]
    scope,=re.findall(r"scope.company_id='([0-9a-f-]{36})'::uuid",parts[0])
    q('''begin;
    insert into account_exit.principals select id,'human' from auth.users;
    -- The APP-286 foundation only supplies the id column and text messages.
    alter table public.messages drop constraint messages_kind_check,
       add check(kind in ('text','image','audio')),alter body drop not null;
    alter table private.attachment_catalog add company_id uuid,add conversation_id uuid,add message_id uuid,add sender_id uuid,
      add media_kind text,add state text,add expected_bytes int,add observed_bytes int,add expected_sha256 bytea,
      add observed_sha256 bytea,add detected_type text,add object_name text;
    create table private.image_message_receipts(message_id uuid,attachment_id uuid);
    create table private.image_metadata(attachment_id uuid,width int,height int,inspection_version text,mode text);
    create table private.audio_pilot_scope(singleton boolean,company_id uuid,enabled boolean,created_at timestamptz,expires_at timestamptz);
    create table account_exit.qa_objects(message_id uuid primary key,owner_id text,payload bytea);
    do $$declare
     co uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; cv uuid;
     orig uuid:=(select id from auth.users where email='gestor@example.invalid');
     nxt uuid:=(select id from auth.users where email='ana@example.invalid');
     cli uuid:=(select id from auth.users where email='cliente@example.invalid');
     k text; m uuid; a uuid; b bytea; n int:=0;
    begin
     insert into public.companies(id,name) values(co,'Mídia QA');
     insert into private.company_controls(company_id,state) values(co,'active');
     insert into private.audio_pilot_scope values(true,co,true,now(),now()+interval '1 hour');
     insert into public.memberships(company_id,user_id,role,state) values(co,orig,'manager','active'),(co,nxt,'staff','active'),(co,cli,'patient','active');
     insert into public.conversations(company_id,patient_id,last_sequence) values(co,cli,2) returning id into cv;
     foreach k in array array['image','audio'] loop
       n:=n+1;a:=gen_random_uuid();b:=convert_to('synthetic-'||k,'utf8');
       insert into public.messages(company_id,conversation_id,sender_id,sender_role,kind,sequence,body) values(co,cv,orig,'staff',k,n,null) returning id into m;
       insert into account_exit.qa_objects values(m,orig::text,b);
       insert into private.attachment_catalog values(a,co,cv,m,orig,k,'ready',length(b),length(b),sha256(b),sha256(b),case k when 'image' then 'image/png' else 'audio/mp4' end,'qa/'||k);
       if k='image' then
         insert into private.image_metadata values(a,1,1,'ffmpeg-9.0.2-image-single-v1','standard');
         insert into private.image_message_receipts values(m,a);
       end if;
     end loop;
    end $$;
    '''+'\n'.join(parts).replace(scope,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')+'commit;')
    return 'prepared'

from uuid import UUID,uuid4
def test_flow(q,rpc,current,post,complete,signup,storage=None):
    prepare(q)
    if storage:storage.setup()
    def api(user,route,**args):
        return post(3000,'rpc/'+route,{'p_'+k:v for k,v in args.items()},current[user])
    def action(user,op,**args):return rpc(user,dict(action=op,**args))
    def verify(person,deny=False):
        rows=q('select company_id,conversation_id,id,kind from public.messages order by sequence').splitlines()
        assert len(rows)==2
        for row in rows:
            co,cv,mid,kind=row.split('|')
            result=post(3000,'rpc/lab199_read',dict(p_company=co,p_conversation=cv,p_message=mid,p_kind=kind),current[person],deny)
            assert (result is None if deny else result['valid']==True)
            if storage:storage.read(person,kind,deny)
    def request():
        req=str(uuid4())
        api('gestor','request_company',request=req,name='Empresa QA',address='Rua de Teste',phone='0000000000',cnpj='12ABC34501DE35')
        return req
    def withdraw(req):
        api('gestor','withdraw_company',request=req,operation=str(uuid4()))
    def loginstate(user):
        return api(user,'my_connect_memberships',after_company=None,after_role=None)['items']

    verify('gestor')
    verify('cliente')
    assert loginstate('gestor')
    request()
    co=loginstate('gestor')[0]['company_id']
    target=action('gestor','people',company=co,name='ana')['people'][0]['id']
    action('gestor','offer',company=co,target=target,method='list')
    item=action('ana','list')['received'][0]
    action('ana','accept',id=item['id'])
    assert action('gestor','review')=={'error':'request'}
    verify('ana')
    verify('gestor',True)
    req=str(UUID(q("select request_id from private.company_registrations where state='pending'")))
    withdraw(req)
    assert q("select count(*) from private.company_registrations where state='pending'")=='0'
    ticket=action('gestor','review')['review']
    assert action('gestor','confirm',review=ticket,phrase='EXCLUIR MINHA CONTA')['state']=='closing'
    for phase in ("connect","auth"):
        if phase=="auth":complete()
        assert loginstate('gestor')==[]
        rpc('gestor',dict(action='list'),True)
        verify('gestor',True)
        verify('ana')
        verify('cliente')
        assert q('select count(*) from account_exit.qa_objects o join account_exit.closed c on o.owner_id=c.subject::text')=='2'
    if storage:storage.preserved()
    signup('gestor')
    assert q("select count(*) from auth.users u left join account_exit.closed c on u.id=c.subject where u.email='gestor@example.invalid' and u.email_confirmed_at is not null and c.subject is null")=='1'
    assert loginstate('gestor')==[]
    verify('gestor',True)
    request()
    assert q("select count(distinct requester_id) from private.company_registrations where cnpj='12ABC34501DE35'")=='2'
    assert q("select count(*) from private.company_registrations where state='pending'")=='1'
    assert q("select count(*) from private.company_registrations where state='rejected'")=='1'
