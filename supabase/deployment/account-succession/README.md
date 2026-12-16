# APP-199 · Operação restrita ao pré-alfa do Connect

As migrações `20261216223304` e `20261216224220` são o registro da aplicação no projeto de pré-alfa. Não reaplicar. O SQL de laboratório em `supabase/candidates` não serve para esse ambiente.

## Limites

A avaliação fica fechada sem rodada vigente. Só o proprietário cadastra os participantes sintéticos no esquema privado. A rodada exige empresa de teste ativa sem CNPJ, limite de tempo, perfis vinculados à rodada e marcador de QA do Auth em metadados administrativos. Um usuário não consegue aderir pelo próprio perfil. O acesso comum não inclui a operação administrativa. A capacidade `account.delete` exige operador elegível com autorização válida, leitura de metadados, TOTP e sessão AAL2. A revisão vincula sujeito, sessão, autor e motivo, vale por dois minutos e requer confirmação textual.

O fluxo exclui da avaliação pessoas sem classificação, contas técnicas, privilegiadas, com solicitação empresarial registrada ou vínculo de outra empresa. O roteiro isolado de pedidos e múltiplas empresas continua necessário. Não migrar pessoas reais para a rodada. A conta encerrada perde os vínculos e o acesso protegido. A empresa preserva gestor, histórico e mídias. O app trata a resposta 401 de conta encerrada ao atualizar o painel. Não há expulsão instantânea de uma tela ociosa.

## Baixa lógica no Auth

Executar em estação de operação com CLI oficial autenticada e autorização administrativa do Connect. Não incluir o executor no cliente. O argumento é o UUID da rodada, nunca um ID de usuário. Se a CLI estiver instalada como módulo JS, `CONNECT_SUPABASE_CLI_JS` pode indicar apenas o caminho do executável JS oficial. Não imprimir o ambiente ou a saída interna da CLI.

```sh
node supabase/deployment/account-succession/finalize-qa.mjs "$UUID_DA_RODADA"
```

Cada execução lê no máximo um pedido pela RPC de serviço. O executor confere o projeto, a identidade sintética, o domínio inválido reservado e a rodada. O Auth Admin recebe `should_soft_delete`. O recibo exige `auth.users.deleted_at`, bloqueio da conta e nenhum vínculo não revogado. A saída permitida é `completed`, `reconciled`, `empty` ou falha genérica. Não há processo recorrente. Em interrupção, conferir o recibo e aguardar o fim da reserva de dois minutos. Se o Auth já processou, reconciliar o mesmo pedido. Fila vazia isoladamente não comprova conclusão, pois pode haver reserva ou escopo vencido. Verificar que não haja `auth_completed is null` antes de fechar a rodada.

## Encerramento e contenção

Retirar permissões temporárias, invalidar sessões e fatores de teste, conferir baixas, fechar a rodada e retirar a empresa sintética de circulação, sem remover auditoria. Conferir as contagens novamente em outra transação. Se for preciso retirar a interface RPC do ambiente, o dono pode usar [hold.sql](hold.sql) depois de drenar as baixas e conferir que não há rodada nem autorização ativa. O script revoga execução e restaura o contrato de capacidades anterior. Preserva tabelas, eventos e bloqueios, sem recuperar contas encerradas. A baixa lógica no Auth é irreversível. A reentrada cria outro identificador.
