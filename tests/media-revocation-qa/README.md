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

## Prova integrada com uma foto

Execute `node tests/media-revocation-qa/real-stack.mjs` na raiz do checkout. O executor usa somente as imagens locais e inicia Postgres, GoTrue, PostgREST, Edge e Storage API com backend de arquivos, sem acesso externo ou portas publicadas. O cliente roda em contêiner separado. Os três usuários sintéticos entram por senha no GoTrue. A função Edge assina o GET S3 com a sessão do funcionário, e o Storage verifica a assinatura.

O banco contém uma fotografia de teste do estado de uma mensagem já publicada, com um único PNG de 16 × 16. As funções de autorização, resolução de imagem e revogação vêm dos SQL do candidato. O único registro de cada vínculo fica em `public.memberships`. A política de Storage da fixture restringe a inserção ao autor da foto e usa o resolvedor do catálogo para a leitura S3. O modelo usa a fixture de moderação sem sanções e começa com dois vínculos ativos. O escopo desta prova é leitura e revogação. Inspeção de upload, implantação das políticas completas e interface Android têm evidências separadas.

| Observação | Resultado |
| --- | --- |
| Funcionário escolhe Norte e abre a foto pelo cliente de transferência | HTTP 200, 77 bytes PNG. SHA-256 `01d2331ff50b971d55e18aaa7ccc1917c3c319d640d0d9c7fa68cf82bc4460eb`. |
| Gestor revoga Norte pela RPC normal | Um evento de auditoria de revogação. |
| Nova leitura, com a mesma sessão | A RPC de autorização retorna HTTP 400 e SQLSTATE `P0001`. O Edge responde HTTP 503 com 24 bytes de JSON e zero bytes de imagem. O Storage registra apenas o GET anterior à revogação. |
| Retorno do resolvedor de contexto | Estado `choose`, somente Sul disponível. Zero consultas à conversa de Sul até a escolha explícita. Depois da escolha, uma consulta retorna HTTP 200 e somente a conversa de Sul. |

O executor confere a remoção dos contêineres pelo identificador exclusivo da execução.
