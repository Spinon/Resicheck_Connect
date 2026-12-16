# APP-199: ephemeral Supabase Storage only. Keep auth tokens in process memory.
import json
import os
import socket
import struct
import sys
import zlib
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

def images(rgb):
    def chunk(key,data):
        return struct.pack('>I',len(data))+key+data+struct.pack('>I',zlib.crc32(key+data))
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))
            +chunk(b'IDAT',zlib.compress(b'\0'+rgb))+chunk(b'IEND',b''))

def silence():
    # 12 AAC-LC stereo silence frames at 44100 Hz in an ISO BMFF container.
    def ints(*values):return struct.pack('>'+'I'*len(values),*values)
    def box(name,data):return ints(8+len(data))+name.encode('ascii')+data
    def full(name,data,flags=0):return box(name,ints(flags)+data)
    frames=12
    duration=frames*1024
    aac=bytes.fromhex('211004608c1c')
    header=box('ftyp',b'M4A '+ints(0)+b'M4A isommp42')
    media=box('mdat',aac*frames)
    matrix=ints(65536,0,0,0,65536,0,0,0,1<<30)
    movie=full('mvhd',ints(0,0,44100,duration,65536,0x01000000,0,0)+matrix+bytes(24)+ints(2))
    track=full('tkhd',ints(0,0,1,0,duration,0,0,0,0x1000000)+matrix+bytes(8),7)
    mdhd=full('mdhd',ints(0,0,44100,duration,0x55c40000))
    hdlr=full('hdlr',ints(0)+b'soun'+bytes(12)+b'Sound\0')
    dinf=box('dinf',full('dref',ints(1)+full('url ',b'',1)))
    desc=full('esds',bytes.fromhex('031900010004114015000000000010000000100005021210060102'))
    stsd=full('stsd',ints(1)+box('mp4a',ints(0,1,0,0,0x20010,0,44100<<16)+desc))
    table=box('stbl',stsd+full('stts',ints(1,frames,1024))+full('stsc',ints(1,1,frames,1))
              +full('stsz',ints(len(aac),frames))+full('stco',ints(1,len(header)+8)))
    mdia=box('mdia',mdhd+hdlr+box('minf',full('smhd',ints(0))+dinf+table))
    return header+media+box('moov',movie+box('trak',track+mdia))

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):return None

def mark(*parts):print('STORAGE_',*parts,file=sys.stderr,flush=True)

class Storage:
    bucket='qa199-private'
    def __init__(self,current,query):
        if not __debug__ or [i for _,i in socket.if_nameindex()] != ['lo']:
            raise RuntimeError('Requires an isolated loopback lab with Python assertions enabled')
        self.current=current
        self.q=query
        self.http=build_opener(ProxyHandler({}),NoRedirect())
        self.payloads={'image':images(b'\x19\x99\x07'),'audio':silence(),'control':images(b'\x00\x18\xac')}
    def fetch(self,actor,kind,data=None,denied=False):
        if kind=='bucket':
            assert actor=='service'
            token=os.environ['LOCAL_SERVICE']
            path='bucket'
            mime='application/json'
        else:
            token=self.current[actor]
            path=('object/' if data is not None else 'object/authenticated/')+self.bucket+'/qa/'+kind
            mime='audio/mp4' if kind=='audio' else 'image/png'
        req=Request('http://127.0.0.1:5000/'+path,data=data,headers={'Authorization':'Bearer '+token,'Content-Type':mime})
        try:
            with self.http.open(req,timeout=6) as r:
                assert not denied
                raw=r.read()
                assert r.status in (200,201)
                if data is None:assert raw==self.payloads[kind]
        except HTTPError as e:
            try:code=json.loads(e.read()).get('error','')
            except ValueError:code=''
            if not (denied and e.code in (400,403,404) and code in ('not_found','Not Found','NoSuchKey','AccessDenied','Unauthorized')):
                mark('HTTP',actor,kind,e.code,code if str(code).isalpha() else 'other')
                raise
    def setup(self):
        q=self.q
        assert q('select count(*) from storage.buckets')=='0'
        self.fetch('service','bucket',json.dumps(dict(id=self.bucket,name=self.bucket,public=False)).encode())
        q(POLICY)
        for kind,payload in self.payloads.items():
            if kind!='control':
                hexdata=payload.hex()
                q(f'''begin;
                   update private.attachment_catalog set expected_bytes={len(payload)},observed_bytes={len(payload)},
                    expected_sha256=sha256(decode('{hexdata}','hex')),observed_sha256=sha256(decode('{hexdata}','hex'))
                    where media_kind='{kind}';
                   update account_exit.qa_objects set payload=decode('{hexdata}','hex')
                    where message_id=(select message_id from private.attachment_catalog where media_kind='{kind}');
                   commit;''')
            self.fetch('cliente' if kind=='control' else 'gestor',kind,payload)
        self.before=self.inventory()
        self.fetch('cliente','control')
        self.fetch('gestor','control',denied=True)
        mark('uploads',len(self.before.splitlines()),'bytes',*[len(b) for b in self.payloads.values()])
    def inventory(self):
        assert self.q('''select count(*) from storage.objects o join public.conversations v on true
          left join private.attachment_catalog a on a.object_name=o.name
          where o.bucket_id='qa199-private' and o.owner_id=case when o.name='qa/control' then v.patient_id::text else a.sender_id::text end''')=='3'
        return self.q("select id,name,owner_id,version from storage.objects where bucket_id='qa199-private' order by name")
    def read(self,user,kind,denied):
        self.fetch(user,kind,denied=denied)
        if kind=='audio':mark(user,'denied' if denied else 'ok','pair')
    def preserved(self):
        assert self.before==self.inventory()
        self.fetch('cliente','control')
        self.fetch('ana','control',denied=True)
        self.fetch('gestor','control',denied=True)
        mark('intact_owners_versions_third_party')

# Deliberately local policies, not a copy of hosted bucket permissions.
POLICY='''
create function account_exit.qa_object_access(key text,writing boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare a private.attachment_catalog; d jsonb;
begin
 if not private.active_actor() then return false; end if;
 if key='qa/control' then return exists(select from public.conversations where patient_id=auth.uid());end if;
 select * into strict a from private.attachment_catalog where object_name=key;
 if writing and a.sender_id<>auth.uid() then return false; end if;
 if a.media_kind='image' then d:=private.image_message_resolve(a.company_id,a.conversation_id,a.message_id);
 elsif a.media_kind='audio' then d:=private.audio_message_resolve(a.company_id,a.conversation_id,a.message_id);
 else return false;end if;
 return d->>'messageId'=a.message_id::text;
exception when no_data_found or raise_exception then return false;
end $$;
revoke all on function account_exit.qa_object_access from public,anon;
grant execute on function account_exit.qa_object_access to authenticated;
create policy qa199_insert on storage.objects for insert to authenticated
 with check(bucket_id='qa199-private' and account_exit.qa_object_access(name,true));
create policy qa199_read on storage.objects for select to authenticated
 using(bucket_id='qa199-private' and account_exit.qa_object_access(name,false));
'''
