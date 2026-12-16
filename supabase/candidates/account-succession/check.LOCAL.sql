do $$begin
 assert (select count(*) from account_exit.closed where auth_completed is not null)=2;
 assert (select count(*) from account_exit.events where action='admin-delete' and reason='Encerrar teste isolado')=1;
 assert (select count(*) from account_exit.events where action='self-delete')=1;
 assert (select count(*) from public.messages m join public.profiles p on p.id=m.sender_id
   where m.body='Histórico sintético' and p.display_name='Conta excluída')=1;
 assert not exists(select from public.memberships m join account_exit.closed c on c.subject=m.user_id where m.state<>'revoked');
 assert (select count(*) from auth.users where deleted_at is null and email in ('caio@example.invalid','davi@example.invalid'))=2;
 assert (select count(*) from public.memberships m join auth.users u on u.id=m.user_id join public.companies c on c.id=m.company_id
   where m.role='manager' and m.state='active' and (c.name,u.email) in (('Norte','ana@example.invalid'),('Sul','bruno@example.invalid')))=2;
end $$;
select json_build_object('humans',(select count(*) from account_exit.principals where kind='human'),
'companies',(select count(*) from public.companies),'managers',(select count(distinct company_id) from public.memberships where role='manager' and state='active'),
'pending',(select count(*) from public.memberships where state='pending'),'messages',(select count(*) from public.messages),
'closed',(select count(*) from account_exit.closed),'softDeleted',(select count(*) from auth.users where deleted_at is not null),
'self',(select count(*) from account_exit.events where action='self-delete'),
'admin',(select count(*) from account_exit.events where action='admin-delete' and length(reason)>=8),
'completed',(select count(*) from account_exit.closed where auth_completed is not null),
'accepted',(select count(*) from account_exit.offers where state='accepted'));