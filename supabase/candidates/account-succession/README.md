# APP-199 · Somente laboratório isolado

Este diretório não faz parte das migrações. O cliente consulta a disponibilidade por sessão. Sem a RPC e a autorização do servidor as ações permanecem ocultas. A autoridade local é explícita, fechada por padrão. Apenas o laboratório provisiona as classificações de pessoa, operador e serviço. O operador precisa ainda de permissão de leitura global, autenticação de dois fatores e sessão recente. Nunca deduzir autoridade por e-mail ou pelo papel de gestor.

## Ensaio em banco descartável

1. Usar a base temporária de APP-286 com Auth, SMTP local, PostgREST, perfis por e-mail, vínculos, convites secretos e controles de moderação. Aplicar `exit.LOCAL.sql` somente nessa base, antes de iniciar PostgREST.
2. Criar e confirmar no app seis perfis do domínio reservado de `seed.LOCAL.sql`. Usar os nomes Gestora Clara, Ana Teste, Bruno Teste, Cliente Teste, Davi Teste e Caio Teste. Executar a semente uma vez. Ela verifica a população antes de inserir vínculos fictícios.
3. Em Python, executar `regression_local.run(query, rpc)`. O adaptador query devolve a saída escalar de psql -XqAt com ON_ERROR_STOP. O adaptador rpc recebe nome da fixture, objeto e indicador de recusa. Ele chama POST rpc/connect_account_exit_v1 com o objeto em p e a sessão de senha do próprio ator. Exigir sucesso ou, só para recusas, HTTP 400 P0001. Não aceitar erro de transporte como recusa.
4. Cadastrar TOTP no Auth local para o operador. Entrar no app com senha e segundo fator. Em Administração da plataforma → Gestão → Excluir conta de usuário, testar recusa da gestora, depois confirmação com motivo do cliente de teste. Verificar as duas empresas em Minha conta na sessão da gestora. Propor Norte para Ana e Sul para Bruno via link. Testar recusa enquanto houver gestão e efetivar pelo destinatário certo. Confirmar pelo titular após os dois aceites.
5. Executar `finalize_local.finish(query, local_admin, isolated)` no servidor isolado. O segredo de serviço é efêmero e exclusivo do Auth local. A rotina consulta a fila interna, nunca aceita um alvo do navegador. Repetir após conclusão e conferir `check.LOCAL.sql`. Descartar o laboratório.

## Fronteira do candidato

A transação fecha o perfil no Connect e revoga os vínculos e convites pertinentes. A baixa no Auth é uma segunda etapa pelo [Admin API](https://supabase.com/docs/reference/javascript/auth-admin-deleteuser) com soft delete. A operação de Auth é irreversível e só foi preparada para atores sintéticos. Se interrompida, o perfil continua fechado e o executor consulta o estado antes de repetir. Não há exclusão física de mensagens, documentos, mídia, empresa, registros de autoria ou auditoria. Não há prazo de expurgo definido. Registro empresarial em análise bloqueia o encerramento e deve ser retirado primeiro.

Antes de habilitar fora do laboratório, revisar retenção por classe, arquitetura de chaves e sessões, classificação autoritativa de todas as identidades técnicas e privilegiadas, representação da empresa e catálogo de bloqueios reais. Vincular a permissão específica ao cadastro oficial de ADM, substituir o proprietário do laboratório pelo executor mínimo autorizado e integrar a finalização com recibo e tratamento de indisponibilidade. Não executar os arquivos LOCAL no pré-alfa compartilhado.

## Regressão adicional de sessão, mídia e novo pedido

Subir uma base limpa e instalar também `media-probe.LOCAL.sql` antes do PostgREST. Criar apenas gestor, ana e cliente, cada qual com e-mail confirmado localmente no domínio reservado e perfil próprio. Em vez de seed.LOCAL.sql, chamar `media_local.test_flow(query, rpc, current, post, complete, signup)`. A função usa as mesmas interfaces do teste anterior e do laboratório de MFA. current é o mapa volátil de sessões de senha, post chama o serviço de loopback, complete processa a baixa pelo executor local e signup refaz o cadastro com confirmação e substitui apenas a sessão do ator recriado.

O teste reutiliza as funções de resolução de mídia do projeto e parametriza a empresa do piloto de áudio para a empresa sintética. O catálogo reduzido e os dois objetos com proprietário e carga sintética ficam no PostgreSQL descartável. Não há bucket externo, assinatura S3, decodificação ou teste de reprodução. O objetivo é comparar a autorização e os hashes das mesmas mensagens pelos três perfis antes e depois da sucessão e do encerramento. Uma baixa Auth real com objetos no Storage compartilhado continua fora do alcance deste ensaio.

## Variante com Storage real em laboratório

Usar somente a base vazia do cenário acima em uma rede isolada, com apenas loopback, Python com asserções, GoTrue e PostgREST locais. Subir também `supabase/storage-api@sha256:4a71028f91060c8d2e86d7426faa6841947d63f4ee97f9683d058d3ec367fb6c` em `127.0.0.1:5000`, com `STORAGE_BACKEND=file`, `/var/lib/storage` em tmpfs e o papel de banco `supabase_storage_admin` local. Aguardar `/status`. Usar somente as chaves efêmeras do laboratório, com o mesmo emissor que o Auth local. Passar `LOCAL_SERVICE` ao processo de teste apenas para criar o bucket privado vazio. Os três uploads e as leituras usam as sessões dos próprios atores.

```python
from storage_local import Storage
media_local.test_flow(query, rpc, current, post, complete, signup,
                      storage=Storage(current, query))
```

A política de teste limita as operações ao bucket de QA e consulta os resolvedores de imagem e áudio do Connect. Comparar bytes, IDs, proprietários e versões dos objetos até a baixa lógica no Auth. Conferir a recusa da sessão antiga e da conta recriada e a privacidade da imagem de controle do cliente. Descartar o laboratório inteiro. Este teste cobre leituras autenticadas locais, sem validar políticas hospedadas, URLs assinadas previamente ou reprodução do arquivo.
