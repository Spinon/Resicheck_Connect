-- Minimal catalog for a single pre-existing synthetic published image.
-- No worker RPC, inspection capability, file bytes or grants on private tables.
create table private.image_company_rollout(company_id uuid primary key, enabled boolean not null);
create table private.attachment_catalog(id uuid primary key, company_id uuid, conversation_id uuid, message_id uuid unique,
  sender_id uuid, media_kind text, state text, expected_bytes integer, observed_bytes integer,
  expected_sha256 bytea, observed_sha256 bytea, detected_type text, object_name text unique);
create table private.image_metadata(attachment_id uuid primary key, width integer, height integer, mode text, inspection_version text);
create table private.image_message_receipts(message_id uuid primary key, attachment_id uuid unique);
alter table public.messages drop constraint messages_kind_check;
alter table public.messages alter column body drop not null;
alter table public.messages add constraint qa_message_kind check ((kind='image' and body is null) or (kind='text' and body is not null));
