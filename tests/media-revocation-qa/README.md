# Leitura de foto após revogação

Na raiz do checkout, execute `node tests/media-revocation-qa/check.mjs` com o Docker Desktop no contexto Linux e as imagens locais indicadas em `check.mjs`. O teste usa o compilador TypeScript já instalado no app. Nenhuma imagem é baixada.

O teste materializa os módulos do cliente e da função em um diretório temporário. Substitui somente os valores de configuração enumerados, exige a quantidade esperada de ocorrências e recusa referências remanescentes ao projeto hospedado. A origem da versão distribuível é conferida no código original antes da montagem. A entrada de QA não é importada pela aplicação. O contêiner Edge tem rede `none`. A sonda compartilha apenas esse namespace, sem portas publicadas, volumes do usuário, chaves de serviço ou credenciais do projeto. A montagem do código é somente leitura. O executor remove os contêineres da sua execução e a cópia temporária.

## Configuração para a pilha descartável completa

| Componente | Contrato local dentro do namespace compartilhado |
| --- | --- |
| Cliente e Edge | Origem exata `http://127.0.0.1`. A montagem de verificação serve só a função nessa origem. Na montagem completa, o gateway ocupa a porta 80 e encaminha a rota da função para o Edge em porta interna. |
| Auth | `GOTRUE_JWT_ISSUER=http://127.0.0.1/auth/v1`. A função consulta o usuário no Auth e confere emissor e sessão. A chave pública anônima da montagem completa deve pertencer ao tenant descartável. |
| PostgREST | Encaminhar `/rest/v1/rpc/` às RPCs normais do candidato com o JWT da pessoa autenticada. |
| Storage | Tenant `connect-media-revocation-qa`, região `us-east-1`, bucket privado `connect-private-images`. Preservar no GET assinado o host `127.0.0.1` e o caminho canônico `/storage/v1/s3/connect-private-images/…` ao encaminhar ao Storage. |
| Inspeção | Usar a fila e o codec locais para levar uma única foto de quarentena a pronta. A abertura exige uma mensagem publicada e um descritor autorizado. |

## Limite verificado

A montagem histórica de APP-271 em `dynamic-consumer/real-stack-flow.mjs` usa Auth, PostgREST e arquivos no Storage reais. Seu `readPublished` escolhe `storageGet` e lê pela API de objeto autenticado. O modelo de inspeção possui registros próprios em `image_dynamic.memberships` e copia os vínculos iniciais para `public.memberships`. A RPC normal de revogação do candidato altera `public.memberships`. Adaptar somente endereços ou revogar manualmente nas duas tabelas não demonstraria o comportamento do candidato integrado.

O teste executável cobre a montagem do Edge e as origens admitidas. Para o aceite de mídia, a próxima montagem precisa instalar o catálogo integrado de vínculos e mídia e usar o leitor S3 do candidato. Com as duas empresas sintéticas, seguir o roteiro de uma foto em `docs/project/AMBIENTE.md`, mantendo a sessão normal do funcionário durante a revogação. Registrar tamanho e SHA-256 antes, o status e os bytes de imagem depois e a abertura explícita da empresa Sul.
