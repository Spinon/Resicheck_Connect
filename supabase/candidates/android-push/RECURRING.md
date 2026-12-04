# Despacho de notificações Android

Candidato local de APP-028/051. A mensagem entra pela RPC normal do chat. No mesmo commit de `message-accepted`, a fila privada grava uma linha por mensagem e instalação elegível. O registro de um dispositivo usa a mesma fila com eventos de desafio. As linhas contêm somente tipo, identificadores, estado e hora de entrada. A instalação começa com eventos novos. Desafios anteriores ainda pendentes podem ser renovados pelo registro normal após a expiração.

O processo chama `runPushDispatcher` em `recurring.mjs`, com uma conexão privada que faça commit a cada consulta, o projeto e pacote permitidos, um fornecedor de token OAuth, um sinal de encerramento e uma função de diagnóstico. O mesmo transporte verifica a sessão e o destinatário antes de cada tentativa. O índice parcial mantém no percurso de consulta somente as linhas pendentes.

| Momento da interrupção | Resultado na retomada |
| --- | --- |
| Antes da reserva para o POST | A linha continua pendente. O próximo processo revalida o destino. |
| Da reserva até a gravação do recibo | A linha fica `unknown`. A rotina segue com as outras e preserva esta para conferência. Isso também pode suprimir um aviso se a queda ocorrer antes da transmissão. |
| Após gravar o aceite | A linha `accepted` permanece fora da seleção. A repetição do envio do chat com a mesma chave também preserva a identidade da mensagem. |
| Destino perdeu elegibilidade durante a parada | Ao retomar, o despachante grava `skipped`. O provedor recebe zero chamadas para esse destino. |

## Reprodução local

Na raiz, rode `node supabase/candidates/android-push/test.mjs` e `node --test supabase/candidates/android-push/fcm-transport.test.mjs`. O primeiro usa a fundação do chat e PostgreSQL descartável, instala registro, consulta de destinos, recebimento e por último `outbox.sql`. A resposta do FCM é simulada em HTTP de loopback. O teste põe dois processos na mesma reserva e mata um processo depois da resposta HTTP, antes do commit do recibo.

## Operação pendente no pré-alfa

A unidade preparada em `service/connect-android-push.service` inicia `service/entry.mjs`, que usa o mesmo despachante. A instalação no pré-alfa ainda depende da configuração abaixo. Na operação, acompanhar a idade da primeira pendência, rejeições e resultados incertos e definir retenção. O candidato trata as respostas definitivas de recusa como terminais e evita repetir transmissões ambíguas. O prazo do aviso no FCM começa na transmissão. Uma política para avisos que envelheceram na fila durante uma parada longa continua pendente.

A pausa do consumidor conserva o acúmulo de eventos. Para retirar a captura em uma instalação futura, primeiro parar o consumidor e depois remover em transação somente os gatilhos `queue_android_message` em `private.audit_events` e `queue_android_enrollment` em `connect_push.enrollments`, preservando a tabela e seus recibos. A implantação hospedada, as permissões do executor e o recebimento em aparelho físico exigem validação própria.

## Unidade de push preparada

A composição espera Node 22 ou superior em `/usr/bin/node`, os módulos de runtime desta pasta em `/opt/connect-android-push` e as dependências de `service/package-lock.json` instaladas com `npm ci --omit=dev --ignore-scripts` na subpasta `service`. O binário, o código e a configuração devem ser administrados fora da conta de serviço. A conta e grupo Linux exclusivos são `connect-android-push`. Não há dependência de processo, credencial ou diretório operacional dos serviços de mídia.

- Em `/etc/connect-android-push/config.json`, configurar `projectId`, `androidPackage`, `dbHost`, `dbPort` (inteiro), `dbName` e `oauthTokenFile` (caminho absoluto). Usar TLS com validação de certificado e nome no banco remoto. `dbCaFile` é opcional para CA privada. TCP local sem TLS só é aceito para o literal 127.0.0.1 sem CA explícita.
- Entregar a senha exclusiva do papel `connect_push_dispatcher` pelo `LoadCredential` do systemd, a partir de `/etc/connect-android-push/db-password` legível apenas por root. O papel precisa enxergar as linhas de trabalho privadas sob RLS, ler a fila, atualizar somente `state` e usar os dois resolvedores de destino. As funções atuais são `SECURITY INVOKER` e dependem de relações privadas. Antes de operar, comprovar resolução com o papel dedicado e um limite de acesso revisado pelo proprietário. A unidade não cria papéis, políticas nem grants. Não usar proprietário, BYPASSRLS ou credencial administrativa para preencher essa dependência.
- Um emissor autorizado deve renovar o OAuth curto por substituição atômica de um arquivo privado em diretório próprio, somente leitura para o serviço. Campos do arquivo: `projectId`, `accessToken`, `expiresAtMs` (Unix em milissegundos). A identidade do emissor precisa de `cloudmessaging.messages.create` apenas no projeto configurado, com escopo OAuth `firebase.messaging`. Cada tentativa exige projeto correspondente e validade residual superior a 30 segundos antes da reserva. O rótulo de projeto é uma conferência local; o isolamento de fato depende do IAM. Faltando a renovação, o evento continua pendente. O candidato não instala o emissor.
- A unidade vem desabilitada. Para o aceite em Linux, primeiro verificar com `systemd-analyze verify` e executar o entrypoint com `--check` no contexto das credenciais dedicadas. Essa opção verifica formato e legibilidade da configuração estática. Verificar separadamente banco, RLS e renovação do emissor. Somente depois da configuração autorizada cabe criar o marcador `/etc/connect-android-push/ENABLED` e iniciar a unidade. Falha do processo permite reinício após 20 s, até cinco partidas em cinco minutos. Configuração inválida devolve 78; não há prazo máximo de execução. SIGTERM interrompe o loop e fecha o pool. A reversão é parar/desabilitar só esta unidade e retirar o marcador. Isso conserva a fila e os recibos.

## Verificação focal e aceite de aparelho

Na estação Windows com PostgreSQL 17, instalar as dependências fixadas em `service` e rodar da raiz `node --test supabase/candidates/android-push/service/service.test.mjs`. O teste confere as diretivas da unidade, a saída 78 sem configuração e 0 com configuração sintética. Ele inicia o entrypoint real com o papel de teste em PostgreSQL e uma função de destino sintética, encerra o processo após o primeiro aceite, enfileira o segundo evento durante a parada e inicia um novo processo. O transporte FCM é simulado só no processo de teste. Dois eventos resultaram em dois POSTs distintos. O supervisor do ensaio é o processo de teste no Windows. A ativação e o restart automático pelo próprio systemd ainda precisam de aceite Linux.

O aceite em Android físico é independente da instalação do serviço. Com uma conta QA e instalação elegível, confirmar processo encerrado pelo sistema, pacote fora de estado de parada forçada e tela bloqueada. Enviar um único texto normal de outra conta e correlacionar evento, aceite FCM e um aviso genérico antes de reabrir o app. Registrar separadamente aparelho e versão Android. Forçar parada pelo usuário deixa o pacote parado até abertura explícita e não representa morte normal de processo.
