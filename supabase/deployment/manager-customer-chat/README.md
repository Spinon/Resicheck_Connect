# APP-286 · Atendimento do gestor no pré-alfa

A migração `../../migrations/20261216221643_connect_manager_customer_chat.sql` corresponde ao registro efetivo do projeto Connect. O arquivo local anterior tinha prefixo 20261216140500. Não reaplicar. A conferência do texto normalizado no catálogo e no Git deu MD5 `8bbb1aa73a2ff6db7570d61fa96b7ddf`.

Para revisar o estado, consultar as seis assinaturas e comparar os hashes de corpo da guarda inicial. Conferir também os donos, os privilégios de execução e os do esquema. Não misturar revisões nem mudar concessões manualmente.

Se houver regressão e a reversão for autorizada, usar `restore_staff_only.sql` pelo executor de migrações do Connect como nova migração compensatória. A transação exige os seis corpos posteriores, restaura os anteriores e verifica permissões e hashes antes do commit. Recusa alterações concorrentes de versão detectadas na guarda. Coordenar uma única intervenção por vez. Reconciliar o novo número do catálogo com o repositório e provar a caixa do funcionário e o histórico do cliente. A reversão volta à regra de atendimento anterior. Preserva mensagens já enviadas, contas, vínculos, dados e histórico de migrações.

A compensação foi exercitada apenas em PostgreSQL descartável, inclusive interrupção, restauração exata e reaplicação. Nenhuma rotina deste diretório instala a exclusão de contas da APP-199.

## APP-286 · Recibos no atendimento do gestor

Em 17/12, o gestor conseguia atender pelo mesmo chat e recebia HTTP 400 nas operações de recebimento e visualização. A função de recebimento ainda exigia o papel de funcionário. A visualização chama essa função antes de registrar a evidência da tela.

No candidato, a primeira leitura de um integrante autorizado que atende o cliente conta pela empresa, incluindo o gestor ativo dessa empresa. Não há atribuição de papel de funcionário. Continuam obrigatórios sessão válida, vínculo ativo, conversa legível, direção correta e mensagem exata. Abrir a lista não marca leitura. A primeira data permanece quando outro integrante lê.

A [migração de recibos](../../migrations/20261217175424_connect_manager_customer_receipts.sql) muda um predicado em uma função privada. Confere assinaturas, hashes, proprietário e permissões. Aplicada só no Free de QA, com o mesmo número e sufixo local connect_free_manager_receipts. Nenhuma aplicação na Pro. Antes de qualquer implantação, conferir o catálogo de destino e compatibilidade do executor. Não forçar uma definição diferente. A [compensação específica](restore_staff_receipts.sql) preserva recibos já gravados. Em caso de reversão completa, restaurar os recibos antes do atendimento do gestor.

No PostgreSQL descartável, carregar as funções de recibo, o atendimento do gestor e a correção. Executar [o caso de recibos](../../tests/manager-receipts-286.sql) após o trecho inicial de rls_cases.sql anterior ao primeiro insert em private.platform_grants. São 14 verificações. Conferir compensação pelos corpos e permissões originais, reaplicar e executar [o caso de atendimento](../../tests/manager-customer-286.sql) numa nova transação com a mesma preparação. Não rodar fixtures no banco hospedado.
