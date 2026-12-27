# APP-007 · Conta única por CPF

A migração `../../migrations/20261227150000_connect_unique_cpf.sql` faz cada conta nova exigir um CPF que nenhuma outra conta use. A conta continua abrindo na hora, sem análise manual. A estrela de identidade verificada segue opcional.

## Histórico

- Até a 0.0.43, o cadastro pedia o CPF e a conta nascia suspensa até alguém aprovar a identidade. O banco só recusava CPF repetido nessa aprovação. Dois pedidos pendentes podiam ter o mesmo CPF.
- A mudança de 13/12 (`e23a913`), publicada na 0.1.0, passou a abrir a conta com e-mail confirmado e nome. O CPF saiu da tela e a unicidade deixou de valer na prática.
- O commit não registra o motivo. Os itens APP-263 e APP-264 mostram que as contas de teste precisaram de perfis preparados à mão antes disso.

## Regra

- O CPF é guardado só como HMAC, nas tabelas que já existiam. Um gatilho confere todas as gravações, sob a trava que já serializa o cadastro.
- A resposta a um CPF em uso é `registration_state: not_started`, sem motivo. Depois de cinco recusas em 24 horas, a mesma pessoa recebe essa resposta para qualquer CPF. O registro da recusa não guarda o CPF.
- Conta encerrada libera o CPF. Conta suspensa e identidade verificada não liberam.
- O CPF informado não prova titularidade. Se alguém usar o CPF de outra pessoa, a equipe autorizada marca `private.account_identity.identity_state='disputed'` na conta indevida, depois de conferir o caso. Isso libera o CPF e tira o acesso daquela conta. Ainda não há tela para isso.
- Se uma conta verificada for encerrada, a nova conta com o mesmo CPF abre, mas a verificação dela precisa de tratamento manual.

## Contas existentes

Nenhuma conta, CPF ou repetição existente é alterada. Contas sem CPF continuam entrando. O servidor já aceita que elas informem o CPF depois, mas o app ainda não pede.

Para contar, sem mostrar CPF nem pessoa:

```sql
select count(*) as contas,
  count(*) filter (where not exists (select 1 from private.hmac_model_pending h where h.subject = p.id)
    and not exists (select 1 from private.hmac_model_identities i where i.subject = p.id)) as sem_cpf
from public.profiles p;
select count(*) as cpfs_repetidos from (
  select 1 from (
    select a.key_version, a.fingerprint, h.subject from private.hmac_model_pending_aliases a join private.hmac_model_pending h using (request_id)
    union select key_version, fingerprint, subject from private.hmac_model_aliases) c
  where key_version = (select current_version from private.hmac_model_policy)
  group by key_version, fingerprint having count(distinct subject) > 1) r;
```

## Ordem de implantação autorizada

1. Publicar Web e APK que pedem o CPF. Eles funcionam com o banco atual.
2. Aplicar a migração. Ela para sem mudar nada se a função de cadastro divergir ou se a chave do CPF não estiver disponível.
3. A partir daí, versões até a 0.1.4 não conseguem criar conta nova. Quem já tem conta não é afetado.

Para voltar, executar `rollback.sql`. As contas e os CPFs já informados ficam.

Testes: [`tests/unique-cpf-qa`](../../../tests/unique-cpf-qa/README.md).
