# APP-290 · Desistência de empresa

A referência é a base de cadastro da 0.1.3. Antes da implantação autorizada, comparar as cinco definições privadas com `rollback.sql` e conferir proprietário e permissões. Aplicar `../../migrations/20261226040000_connect_restart_withdrawn_company.sql` numa única transação de manutenção antes de atualizar os clientes. Não há novos grants, exclusão ou atualização em massa. Para voltar, restaurar os cinco corpos em uma transação com `rollback.sql`. Preservar pedidos, histórico e revogações já registrados. A reversão volta a apresentar a limitação anterior.

O cadastro novo reconhece somente a desistência **do próprio solicitante**, com o mesmo CNPJ e registro ainda sem gestão. Mantém a chave interna da empresa provisória pelas referências do histórico. O identificador da solicitação, os dados enviados e a conferência são novos. A correção de uma recusa continua separada. As proteções de concorrência, admissão, elegibilidade, titularidade e ativação continuam obrigatórias.

## Reprodução em banco descartável

1. Duas contas sintéticas confirmadas. Na base anterior, enviar um CNPJ fictício com divergência, desistir e tentar novamente. Conferir que a solicitação encerrada aparece como recusada e o envio falha.
2. Aplicar, reverter e reaplicar a migração. Reabrir o cadastro. Conferir formulário vazio, novo ID, nome fantasia opcional limpo e nova consulta. Uma recusa de análise deve manter Corrigir dados. Não usar essa ação para uma desistência.
3. Deixar a conferência pronta em um dispositivo e desistir no outro. A conclusão antiga deve falhar. Atualizar e verificar que o pedido cancelado não aparece nem como recusa. Tentar corrigir e cancelar de outra conta e verificar a recusa.
4. Repetir o cadastro com conferência nova e concluir. Rodar `verify-isolated.sql` apenas nessa bancada com uma empresa e um único gestor. Verificar novamente após tentativas de desistir de empresa ativa. Não usar dados de testadores.
