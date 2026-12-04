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

Para operar continuamente, ainda é necessário integrar um executor supervisionado à fila e ao transporte, com acesso privado mínimo ao banco e identidade de envio limitada ao projeto. Configurar tempo máximo para consultas e para a obtenção do token, acompanhar idade da primeira pendência, rejeições e resultados incertos e definir retenção. O candidato trata as respostas definitivas de recusa como terminais e evita repetir transmissões ambíguas. O prazo do aviso no FCM começa na transmissão. Uma política para avisos que envelheceram na fila durante uma parada longa continua pendente.

A pausa do consumidor conserva o acúmulo de eventos. Para retirar a captura em uma instalação futura, primeiro parar o consumidor e depois remover em transação somente os gatilhos `queue_android_message` em `private.audit_events` e `queue_android_enrollment` em `connect_push.enrollments`, preservando a tabela e seus recibos. A implantação hospedada, as permissões do executor e o recebimento em aparelho físico exigem validação própria.
