// Disposable read snapshot. One already-published image, one membership catalog.
import fs from 'node:fs';
import assert from 'node:assert/strict';
export const read=p=>fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8').replaceAll('\r\n','\n');
const image='supabase/candidates/image-message/';
function definition(file,name){
  const src=read(file);
  const start=new RegExp('create (?:or replace )?function '+name.replace('.','\\.')+'\\s*\\(','i').exec(src);
  assert.ok(start,name);
  const part=src.slice(start.index);
  const delimiter=/\bas\s*(\$\w*\$)/i.exec(part);
  const end=part.indexOf(delimiter[1]+';',delimiter.index+delimiter[0].length);
  assert.ok(end>0,name);
  return part.slice(0,end+delimiter[1].length+1);
}
export function catalog(){
  const removal=read('supabase/candidates/message-removal/definitions.CANDIDATE.sql');
  const columns=read('supabase/candidates/staff-multi-company/rehearsal.sql');
  assert.ok(columns.includes('drop index public.staff_one_active_company;'));
  return [
    read('supabase/migrations/20261106200713_connect_foundation.sql'),
    read('supabase/candidates/chat-dual-role/moderated-catalog.fixture.sql'),
    read('supabase/candidates/chat-dual-role/install.sql'),
    'begin; drop index public.staff_one_active_company;',
    removal.slice(0,removal.indexOf('create function private.message_is_removed')),
    definition('supabase/candidates/message-removal/definitions.CANDIDATE.sql','private.message_is_removed'),
    read('tests/media-revocation-qa/snapshot.sql'),
    definition(image+'normal-activation/install.MANAGED.CLOSED.UNAPPLIED.sql','private.image_catalog_authorize'),
    definition(image+'footer.LOCAL.sql','private.image_message_resolve'),
    definition(image+'catalog.LOCAL.sql','private.image_catalog_resolve_read'),
    definition(image+'user-rpc-catalog-CLOSED.LOCAL.sql','public.authorize_connect_image_transfer_v1'),
    definition(image+'user-rpc-catalog-CLOSED.LOCAL.sql','public.read_connect_image_transfer_descriptor_v1'),
    read('tests/media-revocation-qa/snapshot-access.sql'),
    'commit;'
  ].join('\n');
}
