# APP-286 · Atendimento do gestor no pré-alfa

A migração `../../migrations/20261216221643_connect_manager_customer_chat.sql` corresponde ao registro efetivo do projeto Connect. O arquivo local anterior tinha prefixo 20261216140500. Não reaplicar. A conferência do texto normalizado no catálogo e no Git deu MD5 `8bbb1aa73a2ff6db7570d61fa96b7ddf`.

Para revisar o estado, consultar as seis assinaturas e comparar os hashes de corpo da guarda inicial. Conferir também os donos, os privilégios de execução e os do esquema. Não misturar revisões nem mudar concessões manualmente.

Se houver regressão e a reversão for autorizada, usar `restore_staff_only.sql` pelo executor de migrações do Connect como nova migração compensatória. A transação exige os seis corpos posteriores, restaura os anteriores e verifica permissões e hashes antes do commit. Recusa alterações concorrentes de versão detectadas na guarda. Coordenar uma única intervenção por vez. Reconciliar o novo número do catálogo com o repositório e provar a caixa do funcionário e o histórico do cliente. A reversão volta à regra de atendimento anterior. Preserva mensagens já enviadas, contas, vínculos, dados e histórico de migrações.

A compensação foi exercitada apenas em PostgreSQL descartável, inclusive interrupção, restauração exata e reaplicação. Nenhuma rotina deste diretório instala a exclusão de contas da APP-199.
