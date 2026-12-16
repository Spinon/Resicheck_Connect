-- Install only in the disposable QA database, before PostgREST loads its schema.
create function public.lab199_read(p_company uuid,p_conversation uuid,p_message uuid,p_kind text) returns jsonb language plpgsql security definer set search_path='' as $$
declare d jsonb;
begin
 if p_kind='image' then d:=private.image_message_resolve(p_company,p_conversation,p_message);
 elsif p_kind='audio' then d:=private.audio_message_resolve(p_company,p_conversation,p_message);
 else raise exception 'Unavailable'; end if;
 return jsonb_build_object('valid',exists(select from account_exit.qa_objects o where o.message_id=p_message and encode(sha256(o.payload),'hex')=d->>'sha256' and d->>'messageId'=p_message::text));
end $$;
revoke all on function public.lab199_read from public,anon;
grant execute on function public.lab199_read to authenticated;
