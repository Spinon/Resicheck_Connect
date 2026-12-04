-- The test actor can insert only the one synthetic object. The staff read
-- policy resolves the actual descriptor against public.memberships for every GET.
create function private.qa_photo_access(object_name text, upload boolean) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare a private.attachment_catalog;
begin
  select * into strict a from private.attachment_catalog c where c.object_name=$1;
  perform private.image_catalog_authorize(a.company_id,a.conversation_id);
  if upload then
    return storage.allow_only_operation('object.upload') and auth.uid()=a.sender_id;
  end if;
  if not (storage.allow_only_operation('s3.object.get') or storage.allow_only_operation('s3.object.info')) then return false; end if;
  perform private.image_catalog_resolve_read(a.company_id,a.conversation_id,a.message_id);
  return true;
exception when others then return false;
end $$;
create policy qa_photo_insert on storage.objects for insert to authenticated
with check(bucket_id='connect-private-images' and owner_id=auth.uid()::text and private.qa_photo_access(name,true));
create policy qa_photo_read on storage.objects for select to authenticated
using(bucket_id='connect-private-images' and private.qa_photo_access(name,false));
revoke all on private.image_company_rollout, private.attachment_catalog,private.image_metadata,private.image_message_receipts from public,anon,authenticated,service_role;
revoke all on function private.image_catalog_authorize(uuid,uuid),private.image_catalog_resolve_read(uuid,uuid,uuid),
private.image_message_resolve(uuid,uuid,uuid),private.message_is_removed(uuid,uuid,uuid),private.qa_photo_access(text,boolean),
public.authorize_connect_image_transfer_v1(uuid,uuid),public.read_connect_image_transfer_descriptor_v1(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.image_catalog_authorize(uuid,uuid),private.image_catalog_resolve_read(uuid,uuid,uuid),
private.qa_photo_access(text,boolean),public.authorize_connect_image_transfer_v1(uuid,uuid),public.read_connect_image_transfer_descriptor_v1(uuid,uuid,uuid) to authenticated;
insert into storage.buckets(id,name,public) values ('connect-private-images','connect-private-images',false);
notify pgrst,'reload schema';
