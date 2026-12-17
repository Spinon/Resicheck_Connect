-- Synthetic PostgreSQL fixture only. Run after rls_cases.sql seed in manager-customer-286.sql.
set local role authenticated;
select pg_temp.actor(1);
do $test$
declare
 a uuid:='30000000-0000-4000-8000-000000000001';
 b uuid:='30000000-0000-4000-8000-000000000002';
 ca uuid:='40000000-0000-4000-8000-000000000001';
 cb uuid:='40000000-0000-4000-8000-000000000003';
 ma text:='["50000000-0000-4000-8000-000000000001"]';
 mb text:='["50000000-0000-4000-8000-000000000003"]';
 sent text; first_seen text;
begin
 perform pg_temp.assert_true((public.mark_connect_messages_received_v1(a,ca,ma)->>'newly_received')='1','manager receives');
 perform pg_temp.assert_true((public.mark_connect_messages_visualized_v1(a,ca,ma,'viewport-v1')->>'newly_visualized')='1','manager reads');
 perform pg_temp.assert_true((public.mark_connect_messages_visualized_v1(a,ca,ma,'viewport-v1')->>'newly_visualized')='0','idempotent');
 perform pg_temp.expect_error(format('select public.mark_connect_messages_visualized_v1(%L,%L,%L,%L)',a,ca,ma,'invalid'),'P0001','no viewport');
 perform pg_temp.expect_error(format('select public.mark_connect_messages_received_v1(%L,%L,%L)',b,cb,mb),'P0001','no B membership');
 perform pg_temp.expect_error(format('select public.mark_connect_messages_received_v1(%L,%L,%L)',a,ca,mb),'P0001','wrong conversation');
 perform pg_temp.expect_error(format('select public.mark_connect_messages_visualized_v1(%L,%L,%L,%L)',b,cb,mb,'viewport-v1'),'P0001','no B read');
 select jsonb_build_array(id)::text into strict sent from public.send_text(a,ca,'replyReceipt','Reply');
 perform pg_temp.expect_error(format('select public.mark_connect_messages_received_v1(%L,%L,%L)',a,ca,sent),'P0001','own reply');
 perform pg_temp.actor(3);
 first_seen:=public.lookup_connect_own_message_status_v1(a,ca,ma)#>>'{items,0,visualized_at}';
 perform pg_temp.assert_true(first_seen is not null,'customer sees manager read');
 perform pg_temp.assert_true((public.mark_connect_messages_visualized_v1(a,ca,sent,'viewport-v1')->>'newly_visualized')='1','customer sees reply');
 perform pg_temp.actor(2);
 perform pg_temp.expect_error(format('select public.mark_connect_messages_received_v1(%L,%L,%L)',a,ca,sent),'P0001','staff is not a customer');
 perform pg_temp.assert_true((public.mark_connect_messages_visualized_v1(a,ca,ma,'viewport-v1')->>'newly_visualized')='1','staff still reads');
 perform pg_temp.actor(3);
 perform pg_temp.assert_true((public.lookup_connect_own_message_status_v1(a,ca,ma)#>>'{items,0,visualized_at}')=first_seen,'preserve first read');
end $test$;
reset role;
update public.memberships set state='revoked' where role='manager' and user_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.expect_error($stmt$select public.mark_connect_messages_visualized_v1(
 '30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',
 '["50000000-0000-4000-8000-000000000001"]','viewport-v1')$stmt$,'P0001','revoked manager');
select 'PASS receipt assertions '||current_setting('connect_test.assertions');
rollback;
