# Connect: current context

## 29/12/2026 — Connect 0.1.6 build 56 publicado · desenvolvimento pausado

**Fotos e retomada (APP-054, APP-267 e APP-271).** Na 0.1.5, a última consulta terminou antes da aprovação tardia. A correção fdb1779db50d foi integrada como eb9174b sobre a base pública da 0.1.5. O cliente acompanha a conferência por até 120 s após a transferência, com limite de 15 consultas ou seis erros consecutivos. A seta na prévia consulta a mesma tentativa após a pausa. Se o resultado da publicação for incerto, o cliente confere o recibo. O ajuste não reenvia fotos abandonadas na versão anterior. A foto do relato ficou intocada.

**Entrega do par.** [Web](https://connect.resicheck.com.br/) · [APK](https://drive.google.com/file/d/1YgFipC4K4wFjm137Ip11TEn90p0j5RoK/view) · [Notas para usuários](https://drive.google.com/file/d/1NdUsrqU1xIPo-0M8JwjawPhw-V954pqh/view). [Fonte 47e6016](https://github.com/Spinon/Resicheck_Connect/commit/47e601631d9f6ed70a2c89582637c991b85fe86c), [PR 8](https://github.com/Spinon/Resicheck_Connect/pull/8), automação a8f1eb69f216. [Validar](https://github.com/Spinon/Resicheck_Connect/actions/runs/52593486511), [conferir](https://github.com/Spinon/Resicheck_Connect/actions/runs/52593786566) e [publicar](https://github.com/Spinon/Resicheck_Connect/actions/runs/52594112540) concluídos. APK e notas baixados sem login e conferidos byte a byte por SHA-256. Índice da Web, rotas dos dois convites, JS, CSS, configuração e associação Android verificados.

- APK de 75.789.297 bytes · SHA-256 `ca01ba20d0225682926dd4000a59f25cec9154e264f3f33113af032930efbbf8`. Certificado v2/v3 igual ao 55, SHA-256 `a1f3d659d3e2731acd06b7f2daf47b09e44b47c46b810ce2531d3e99c2056102`.
- ZIP Web · SHA-256 `f763402a4048a02bb55d0aad68b1857f20cfe1310a6a39cd0ce0ef5f23414469`. Índice `a0e6b9f8f2dc1a8548bb38867570448b0b3321d02fd947662cdf47ae1867be10`.
- Android e Web com 329 arquivos comuns conferidos. Passaram 957 testes mobile, seis verificações de tipos e 20 testes da entrega. No emulador Android 16, instalação da 55, login de QA e atualização pela 56 preservaram a sessão, pacote e instante de instalação. Abertura fria, notas e saída verificadas. Sem ensaio em aparelho físico ou repetição da mídia no Android nesta rodada.

**Prova de mídia.** Chromium com os arquivos exatos da candidata e servidor oficial, remetente e destinatário de QA. Duas fotos JPEG sintéticas distintas. Só na primeira foi prolongada a exibição da resposta de espera no navegador por 70,81 s. Publicação real em 80,45 s após a transferência, sem segundo toque. A segunda seguiu o tempo normal. Duas transferências, dois conteúdos distintos, duas mensagens e dois recibos após a entrega. Miniaturas distintas e abertura e reabertura das duas fotos nos dois lados. Áudio existente de QA reproduzido antes e depois da entrega. Depois de publicar, login, chat e áudio passaram na Web oficial. Em tentativas iniciais do destinatário, a consulta de cadastro não concluiu e a tela de vínculos ficou indisponível. Causa não determinada. Em nova entrada normal, sem mudança de dados ou permissões, o destinatário visualizou as duas miniaturas, abriu e reabriu ambas em tela cheia, com correspondência de cores, e saiu (204). Sem novos envios.

**Operação.** Sem migração ou alteração em usuários, permissões ou serviços. Leituras de imagens 381733 → 381753 → 381786, última com 2 s de idade às 16h18 BRT, fila aberta e uma sessão vinculada. Áudio com uma sessão, 45 recibos e nenhuma pendência na verificação. A otimização independente do serviço de imagens segue preparada, sem implantação ou mudança nas garantias da fila. Retomar somente com acesso administrativo autenticado e conferência do pacote.

**Reversão.** Cópia privada Connect-0.1.6-56-retorno.zip conferida, SHA-256 `71de6304cf0e0c1e721181c6d7907d988605938bf158d5f08a71a045586f60da`. Se necessário, usar a ação reverter do fluxo Connect com o manifesto de publicação, confirmar o índice 55 iniciado por b9b9ea2fe0c8, suspender a distribuição do 56 e manter o pacote anterior disponível. Evitar downgrade forçado e preservar dados.

## 28/12/2026 — Connect 0.1.5 build 55 publicado · desenvolvimento pausado

[Web](https://connect.resicheck.com.br/) · [Android](https://drive.google.com/file/d/1PK7oE--2JYn8y4rkXgTFxdjrHvYxZmFU/view) · [O que mudou](https://drive.google.com/file/d/1UZB6JQlHJHlFjjQ0cepJe04Ci8qxM5Va/view). Quem usa o APK oficial 54 pode instalar por cima, sem desinstalar. Para criar uma conta, atualizar antes. Contas anteriores continuam entrando mesmo sem CPF.

- [Fonte integrada](https://github.com/Spinon/Resicheck_Connect/commit/e76a1dfb3b0c37b2c000dfe1e8f03e219c4ef87f) em release/connect-0.1.5-app. Clones limpos para Web e Android, 329 arquivos comuns com impressão ed044b9eadd7e8c502c8f8df6493e1f056cd428b5e7cd08f6d4239dfcfc1b2f9. Tipagem de seis pacotes, 956 testes do app e 19 da entrega passaram. Manifesto 6c734e125985 em [PR 7](https://github.com/Spinon/Resicheck_Connect/pull/7), main ce674f2261e56d0b835e375424df58f670812799. [Validação](https://github.com/Spinon/Resicheck_Connect/actions/runs/52413887589), [conferência](https://github.com/Spinon/Resicheck_Connect/actions/runs/52414012015) e [publicação](https://github.com/Spinon/Resicheck_Connect/actions/runs/52414672386) passaram. A promoção terminou às 21h12 BRT.
- APK de distribuição 75.789.297 bytes, SHA-256 595c6efda1717c5e2359aff598cc281c36e4ed78ad9bfc7654094c35b5782b3a. Mesmo certificado v2/v3 do 54, SHA-256 a1f3d659d3e2731acd06b7f2daf47b09e44b47c46b810ce2531d3e99c2056102. Atualização sobre 54 oficial em emulador descartável Android 16 API 36, pacote, sessão QA, identificador de instalação e hora da primeira instalação preservados, bytes conferidos. APK e notas baixados sem login e verificados. Notas SHA-256 9260284f3a6d60ca4608c97931742e16e80939e2f69b4127c6b1f0ea885e01af.
- ZIP Web 401.238 bytes, SHA-256 647979492a8731ff340446f65a2d02b0f0df1380f8e7099beb32b0dac17970a9. O empacotamento padrão passou do limite de 414.000 bytes. DEFLATE com Zopfli manteve os mesmos arquivos e hashes, sem mudar regra ou automação. HTTPS serviu índice b9b9ea2fe0c8f6ea167f9853d2b72a35fadea0321626f5a07b9d909915606eb9 na raiz e nas duas rotas de convite. JS, CSS, configuração, licenças, associação Android e pixels RGBA do ícone conferidos. metadata.json é do ZIP e não é servido pela rotina.
- APP-024. Recuperação em duas contas de QA com caixas externas controladas, uma na Web candidata e outra no APK oficial. Recebimento pelo remetente oficial, código de oito dígitos, alteração de senha, nova entrada e saída. Reenvio de confirmação fica fora deste lote.
- APP-007. Somente depois de confirmar Web e APK, migração 20261227150000_connect_unique_cpf.sql registrada no Connect como 20261229001236 às 21h12min36 BRT. Mesmos 73 perfis, 47 sem CPF e uma repetição anterior preservada. Gatilho cpf_one_account ativo, dono e restrições de execução conferidos. Login legado sem CPF passou nas duas interfaces depois da migração. Sem cadastro fictício no banco oficial.
- Ensaio descartável de aplicação, reversão e reaplicação com PostgreSQL, GoTrue, PostgREST e SMTP locais. Teste com os arquivos Web obtidos por HTTPS e configuração isolada. Dois cadastros pelo formulário, recusa antes da confirmação, confirmação por e-mail local e entrada. CPF ausente, inválido e repetido recusados, primeiro CPF válido e CPF diferente aceitos, recuperação após falha de rede e zero contêineres restantes. O cadastro novo com CPF no APK foi validado em bancada API 30 na integração. Sem teste em aparelho físico.
- APP-054. Duas fotos JPEG sintéticas diferentes, rolagem até a nova mensagem, miniaturas, abertura e reabertura com comparação de cor. Depois da publicação, conferência em sessão nova sem reenvio e reprodução de áudio. Na prévia de um PNG pequeno, Enviar ficou disponível após confirmar Usar arquivo original. Prévia cancelada sem envio. [Prova Android das imagens](https://github.com/Spinon/Resicheck_Connect/actions/runs/52177438873) em emulador. Prévia de CNPJ autorizada com HTTP 200, sem enviar pedido. APP-271 com poll de até um segundo e uma sessão, 38 → 40 recibos. APP-056 com uma sessão, zero pendências e 44 recibos. Sem mudança na VPS.
- Reversão privada Connect-0.1.5-55-retorno.zip, SHA-256 8570f1dde4b7f7c1df3eec3d299a1042fd18cbd37fb07189ea1316d5db993edb. ZIPs e manifestos 54/55 conferidos e links anteriores preservados. Se voltar clientes, conferir estado e reverter primeiro a exigência do CPF conforme [APP-007](../../supabase/maintenance/app007/README.md), preservando cadastros. Usar reverter do [Connect Web](../delivery/CONNECT-WEB.md) com o mesmo par, conferir índice ae090d826ac82fac104bbd2402e7816b5b087492229f769244756950f1fc247d e suspender divulgação do 55. Sem downgrade forçado.

## 27/12/2026 - Lote 0.1.5 build 55 em integração

A branch `claude/project-thread-fv2sey` parte de `release/connect-0.1.4-app` e junta os PRs 1 a 5, com versão e notas da 0.1.5. Nada foi mesclado na release ou na main, publicado ou alterado no banco hospedado.

Num só APK de bancada, em emulador API 30 com Auth, banco e API locais, passaram: criar conta, abrir o link de confirmação, CPF ausente, inválido e repetido, abrir a conta, trocar a senha com código de 8 números, recusa da senha antiga e entrada com a nova. [Como montar e limites](../../tests/android-qa/README.md). Faltam o APK oficial assinado, um aparelho físico e um e-mail real.

O envio de fotos passou no emulador Android 14 do GitHub e em 132 envios no Chromium, com o lote inteiro. Os testes recuperados no PR 4 acusaram um efeito do PR 5 na rolagem, corrigido na branch do lote em `recent-scroll-ownership.ts`.

O caminho do APK oficial foi ensaiado por inteiro com Firebase e chave descartáveis: preparação, quatro arquiteturas, assinatura, `inspect-messaging39-apk.ps1` e pacote Web. [Como gerar e assinar](../../apps/mobile/candidates/messaging39/README.md).

O pacote Web medido ficou em cerca de 411 mil bytes. O transporte da publicação aceita 414 mil. Conferir o tamanho antes de fechar o próximo lote.

## 27/12/2026 - Fila conferida com commits e notas

A versão atual é a 0.1.4 build 54, na branch `release/connect-0.1.4-app`. O board foi conferido com os commits e as notas da 0.0.36 à 0.1.4 e com as execuções do Connect Web manual. As notas dizem que as versões estão disponíveis no Android. O repositório não registra a prova em emulador ou aparelho das entregas posteriores à 0.0.36, exceto o ensaio da 0.0.39 com transporte sintético (commit bba334a) e os ensaios locais de 04/12 descritos abaixo.

Os itens novos do board, entre APP-272 e APP-290, foram reconstruídos a partir de commits e notas. O campo `provenance` identifica cada um. A fila de planejamento citada no registro de 04/12 não está neste repositório.

Decisões de Lucas em 27/12: a regra de conta única por CPF continua valendo (APP-007). Os testes devem depender dele o mínimo possível, com uso de emuladores e provas feitas por conta própria.

## 27/12/2026 - Recuperação de senha por código (APP-024)

Implementada sobre a 0.1.4, sem bump, build oficial ou publicação. A tela Entrar da Web e do Android oferece Esqueci minha senha. O fluxo passou com GoTrue e PostgreSQL descartáveis e na Web exportada em navegador. Um APK de bancada x86_64 também passou no fluxo inteiro em emulador API 30. Aparelho físico e APK oficial continuam sem prova. O modelo de e-mail hospedado foi trocado em 27/12, com autorização de Lucas. [Preparação e limites](../../supabase/maintenance/app024/README.md) e [prova](../../tests/password-reset-qa/README.md).

## 27/12/2026 - Conta única por CPF (APP-007), no lote aberto

O cadastro volta a pedir o CPF e o servidor recusa um CPF já usado por outra conta. A conta continua abrindo na hora, sem análise. Contas existentes não mudam. A migração `20261227150000_connect_unique_cpf.sql` não foi aplicada ao banco hospedado. Publicar Web e APK antes dela. [Regra, ordem e reversão](../../supabase/maintenance/app007/README.md). Provado com Auth, API e PostgreSQL locais e na Web exportada. Falta o Android do APK candidato.

## 27/12/2026 - Relato de miniatura que mostra outra foto

Aberto e não reproduzido. Nenhum commit entre a 0.0.40 e a 0.1.4 (54) registra uma correção para o relato. O relato não levou a mudança no aplicativo.

O [teste de identidade](../../apps/mobile/tests/image-thumbnail-identity.test.ts) grava empresa, conversa e mensagem nos bytes de cada foto sintética e confere o conteúdo exibido durante trocas de conversa, rolagem, atualização, remoção, falhas e respostas fora de ordem. Passou na 0.1.4 e, com adaptações temporárias, no código das versões 0.0.36 a 0.0.40. Trocas plantadas no leitor foram detectadas. Uma montagem temporária no Chromium, com a miniatura, o codec e o cache Web reais e transporte sintético, também não mostrou troca.

Na leitura do SQL candidato, cada anexo pertence a uma única mensagem e a consulta exige a mesma empresa e conversa. O banco hospedado não foi consultado.

No emulador Android 14 (x86_64), um [app de ensaio](../../apps/mobile/qa/image-identity/App.tsx) usou a tela real da conversa, os módulos Kotlin, o cache em disco e os codecs reais, com servidor e contas sintéticos. A cada quadro, um módulo de teste conferiu a cor desenhada em cada miniatura. Na rodada completa de 27/12 foram 37.582 conferências, sem troca, incluindo rolagem, atualização, duas conversas e três idas à tela inicial. Também coincidiram as 10 fotos abertas, os 20 envios (5 deles após descartar outra foto) e as 6 fotos escolhidas no seletor do Android. O verificador detectou a troca plantada. O workflow `android-image-identity.yml` repete o ensaio sem publicar nada.

Dois problemas à parte, na exibição da foto recém-enviada, foram corrigidos:

- Na Web, a foto visível às vezes ficava só com o ícone de carregar, porque a lista guarda a posição antiga de uma mensagem que mudou de lugar. [`visible-conversation-images.ts`](../../apps/mobile/src/visible-conversation-images.ts) libera também as mensagens entre as visíveis e as últimas oito quando a conversa está no fim. No Android esse problema não apareceu.
- A conversa não descia até a foto enviada quando a pessoa já tinha rolado até o fim, porque a prévia da foto encolhe a lista e a tela entendia que a pessoa saiu do fim. `createEndReader`, em [`recent-arrival-intent.ts`](../../apps/mobile/src/recent-arrival-intent.ts), guarda esse fim até a pessoa subir.

No emulador, sem a correção, os 16 envios feitos a partir do fim deixaram a foto abaixo da tela. Com ela, em três rodadas, isso ocorreu em 0 de 48, e a conversa ficou parada nos 24 envios feitos durante a leitura de mensagens antigas. Rodadas anteriores acusaram a conversa descendo durante a leitura; nos dois casos com registro de rolagem, o ensaio não tinha conseguido subir a conversa, e passou a exigir a subida.

Na Web havia mais uma causa: o navegador muda a rolagem sozinho durante a montagem da tela, e o app interpretava isso como gesto da pessoa. Agora `recent-scroll-ownership.ts` reconhece esses recuos e, só no primeiro segundo após a chegada da mensagem, exige roda, toque, ponteiro ou tecla de rolagem ([`web-scroll-gesture.ts`](../../apps/mobile/src/web-scroll-gesture.ts)) para tratar a mudança como da pessoa. No Chromium, em 12 rodadas, a conversa desceu em todos os 132 envios feitos fora da leitura e ficou parada nos 36 feitos durante ela; sem a correção, deixou de descer 17 vezes em 5 rodadas. Safari e Firefox não foram testados.

Não verificados: câmera, aparelho físico, servidor real e versões anteriores à 0.1.4 no Android. Se o relato voltar, registrar versão, aparelho, tela e se a foto aberta coincide com a miniatura.

## 06/12/2026 - Fechamento local do candidato integrado

O caso `previous-company-revoked` em `apps/mobile/tests/staff-inbox-return.test.ts` percorre Norte, escolhe Sul e retoma a caixa após a revogação de Norte durante a releitura do diretório. Com a resposta pendente, a caixa está vazia. A resposta atualizada permite uma única consulta a Sul. Voltar passa pela ficha de Sul até a lista sem consultar Norte. O teste executa a navegação e o controlador em Node com transporte sintético. O toque no SystemUI já foi medido no emulador com Norte ainda ativa.

O código do aplicativo continua no checkpoint integrado `733056f4c2c9`. O teste adicional e esta nota não alteram o runtime. As condições de promoção constam do checklist de multivínculo e da fila de planejamento. O cliente 0.0.40 permanece no contrato singular. A preparação dos dois emuladores com o APK público 40 é independente do aceite em aparelho físico e da manutenção do worker.

## 04/12/2026 - Leitor da 0.0.40 durante a transição de funcionário

A consulta singular continuou retornando a Norte até a aprovação da Sul. Com os dois vínculos ativos, o leitor entregue retornou falha e o diretório e as caixas por empresa continuaram disponíveis no banco descartável. O ensaio de fechar as admissões preservou as linhas e a auditoria e manteve o índice antigo ausente. [Prova reproduzível e condição de reversão](../../supabase/candidates/staff-multi-company/README.md#compatibilidade-e-checklist-do-lote-integrado).

## 04/12/2026 — Segunda perda de foco durante a retomada da caixa Android

O candidato guarda a empresa e os filtros da caixa durante duas perdas de foco enquanto o diretório recarrega. Ao voltar, confere a mesma sessão e rota e o vínculo ativo no diretório atualizado antes de consultar a caixa. As linhas visíveis são descartadas ao suspender.

O [teste focal](../../apps/mobile/tests/staff-inbox-return.test.ts) usa o host de vínculos e a navegação do app com RPC sintética e resposta do diretório retida. Passaram quatro casos: uma consulta à Sul após revalidação, zero consultas após logout, troca de empresa ou revogação. A tipagem mobile passou. A sequência dupla foi exercitada em Node. A fixture do emulador usada na prova anterior não oferece controle para reter e liberar essa resposta.

## 04/12/2026 — Resposta da leitura após perda de acesso

A RPC de autorização de imagem devolve o mesmo P0001 para a recusa de escopo e para falhas internas capturadas. A função Edge preserva o 503. O teste focal do transporte passou e confirmou uma só tentativa automática de leitura para 403, 404 e 503. A distinção para a interface depende de um sinal específico no contrato SQL. [Contrato, teste e critério para alterar o comportamento](../../tests/media-revocation-qa/README.md#como-o-cliente-trata-a-recusa).

## 04/12/2026 — Leitura de uma foto antes e depois de revogar Norte

A [prova integrada em Docker](../../tests/media-revocation-qa/README.md) usou uma sessão GoTrue de funcionário, um único catálogo PostgreSQL de vínculos, PostgREST, Edge e Storage S3 reais. O cliente do candidato abriu o PNG de 77 bytes em Norte e conferiu seu SHA-256. O gestor revogou Norte pela RPC normal, gerando um evento de auditoria. Na mesma sessão, a nova leitura recebeu 24 bytes de erro JSON e zero bytes de imagem. A RPC recusou a autorização com P0001 e houve apenas um GET assinado ao Storage em toda a jornada. Sul só recebeu consulta após seleção explícita e abriu com HTTP 200.

O objeto e o estado de publicação foram preparados como fixture de leitura. A prova cobre o cliente de transferência e o resolvedor de contexto, sem reexecutar tela ou codec. A limpeza verificou zero contêineres da execução. O produto distribuível e a hospedagem ficaram fora desta alteração.

## 04/12/2026 — Configuração isolada do cliente e do Edge para a prova de mídia

A [montagem reproduzível de QA](../../tests/media-revocation-qa/README.md) materializa o cliente e a função do candidato fora do checkout e fixa a origem e o host S3 em loopback. O Edge Runtime v1.74.2 respondeu por HTTP em namespace Docker sem saída externa ou portas publicadas. O preflight da origem exata retornou 204, o de outra origem retornou 401 e a leitura sem sessão retornou 401. O teste conferiu que o cliente e a entrada Edge distribuíveis continuam recusando a configuração local. A execução removeu os contêineres próprios.

A transferência da foto e a negativa de bytes após revogar Norte seguem pendentes. A montagem anterior de imagens usa o leitor de objeto autenticado e uma cópia de vínculos para o modelo da fila. O caminho do candidato usa GET S3 assinado e a revogação normal atua em `public.memberships`. A combinação requer montar o catálogo integrado e o roteamento S3 sobre Auth e Storage reais no mesmo ambiente descartável. O roteiro abaixo mantém o funcionário na mesma sessão e inclui a escolha explícita de Sul.

## 04/12/2026 — Pré-requisito da prova de mídia depois da revogação

Às 13h55 BRT, uma abertura normal do Docker Desktop tornou disponível o engine Linux 29.7.2. O inventário local incluía Edge Runtime v1.74.2 e Storage API v1.65.1. A faixa 56320–56330 estava livre na verificação. O Docker também iniciou contêineres preexistentes de outro projeto (`resicheck-local`, portas 603xx). Nenhum deles foi usado ou interrompido.

A montagem do candidato exige mais que habilitar Edge e escolher portas livres. No [cliente de transferência](../../packages/chat-client/src/image-transfer.ts), a origem deve coincidir com a constante do projeto hospedado. A [entrada da função](../../packages/chat/src/image-edge-handler.ts) recusa um `SUPABASE_URL` local. A [leitura S3](../../packages/chat/src/image-s3-read.ts) também confere a referência do projeto e assina o host fixo do Storage. O [gerador existente](../../supabase/candidates/image-message/prepare-normal-service-edge.mjs) prepara essa composição hospedada. Nenhuma composição pronta para uma identidade de QA local foi identificada no candidato.

A prova de uma foto permanece pendente. Nenhum contêiner da prova foi criado, nenhuma foto foi enviada e nenhuma solicitação foi feita ao projeto hospedado. O próximo passo é preparar uma composição exclusiva de QA com origem, identidade de projeto e host S3 locais consistentes no cliente e na função, mantendo autenticação, autorização da conversa e assinatura do GET. Com essa montagem, executar uma vez o roteiro Norte/Sul abaixo e medir os bytes recebidos antes e depois da revogação.

## 04/12/2026 — Revogação de funcionário com uma foto no chat aberto

Inspeção do candidato integrado `2e50282e61a2`. A abertura de foto usa o POST autenticado `connect-image-transfer-v1/read`. A função Edge verifica a sessão, resolve o descritor da mensagem, lê o objeto privado usando GET S3 assinado nos cabeçalhos com a sessão do usuário e valida novamente o descritor antes de responder com os bytes. O cliente recebe PNG/JPEG. Na reabertura a partir do cache, o cliente reautoriza o descritor no servidor. A leitura de áudio no protocolo ativo usa seu próprio POST autenticado e revalida o descritor antes e depois da leitura. O cliente não recebe uma URL assinada reutilizável nesses caminhos. Ver [transporte da imagem](../../packages/chat-client/src/image-transfer.ts), [composição Edge](../../packages/chat/src/image-rpc-backend-factory.ts), [leitura privada](../../packages/chat/src/image-private-read.ts), [cache](../../apps/mobile/src/normal-conversation-images.ts) e [áudio](../../packages/chat-client/src/scoped-audio-transfer.ts).

O chat aberto agenda polling HTTP a cada 10 s com timeout de 5 s. A sonda consulta o acesso à conversa antes e depois de buscar a última mensagem. A composição com imagens usa a projeção de histórico v3. Falha de revalidação fecha o contexto capturado. A entrada normal não assina Postgres Changes nem Broadcast, mesmo com Realtime listado na configuração local. Push Android tem transporte próprio. Ver [composição](../../apps/mobile/src/connected-membership-management.ts), [sonda](../../packages/chat-client/src/conversation-head-read.ts) e [tratamento no chat](../../apps/mobile/src/membership-recent-bridge.ts).

**Limite desta rodada.** Não houve serviço completo de mídia disponível: o pipe local do Docker Desktop estava ausente, as portas do projeto 56321–56323 não tinham listener e `supabase/config.toml` declara o runtime Edge desligado. A fixture existente de revogação usa PostgreSQL real com identidade simulada e adaptador HTTP de teste. Ela não serve os bytes do Storage via a função Edge. O cliente de fotos e o leitor S3 têm origens de projeto fixas. A prova integral requer uma composição QA isolada dessas origens, com login normal, PostgREST, a função de leitura, Storage privado e uma foto publicada pelo fluxo de teste.

**Aceite a executar nessa composição:**

1. Entrar com o funcionário de teste ativo em Norte e Sul. Um cliente distinto envia uma única foto sintética na Norte. Conferir no chat do funcionário uma mensagem, o hash e a contagem de bytes da primeira leitura autenticada. Manter a sessão do funcionário e a conversa abertas.
2. Pela área Equipe, o gestor revoga somente o vínculo do funcionário na Norte. Após confirmar a revogação, o cliente envia um texto marcador nessa conversa. Observar a primeira sonda iniciada após a confirmação e a tela até a conclusão do ciclo. O funcionário deve perder a conversa e a prévia, sem receber o texto ou ser levado à Sul.
3. Com a mesma sessão, verificar a tentativa normal de reabertura de Norte. Havendo pedido novo de descritor ou leitura pelo cliente de teste, registrar a negativa e zero bytes de mídia retornados. Se a navegação já bloqueou a tentativa antes do servidor, registrar isso separadamente e verificar a leitura pela interface autenticada de QA com a referência sintética previamente obtida. Distinguir retirada da visualização de exclusão de bytes já baixados.
4. Selecionar Sul explicitamente. Confirmar que seu histórico ainda abre com a mesma sessão e que a foto e o texto de Norte não aparecem. Registrar horários, escopos sintéticos, status e contagem de bytes, sem salvar tokens ou corpos de mensagens.

Não foi executada transferência de anexo nesta rodada. A negativa dos bytes após revogação continua pendente de prova integrada.


## 04/12/2026 — Toque em notificação após trocar de empresa no Android

No candidato integrado, o aviso genérico usa o launcher normal do pacote e um PendingIntent imutável. Antes do ajuste, abrir a bandeja com a caixa da Sul selecionada suspendia o diretório. Ao tocar no aviso anterior da Norte, o usuário voltava à tela Conversas vazia e precisava selecionar a Sul outra vez. A navegação conservava a empresa escolhida.

A prévia Android de multivínculo guarda a referência da caixa e os filtros durante a perda de foco. Ao voltar, só consulta novamente a empresa da mesma rota e sessão se o diretório atualizado trouxer vínculo ativo de funcionário. A consulta usa a autorização normal da caixa. Conversas, mensagens e rascunhos ficam fora dessa referência.

**Prova em emulador API 36.** A conta sintética abriu Pessoa 1 na Norte e digitou Norte41. A instrumentação chamou o apresentador nativo do próprio app enquanto o rascunho estava visível. Com o aviso ainda na bandeja, a pessoa guardou o rascunho e escolheu a Sul. Um toque na notificação real do SystemUI retomou a caixa “Oficina Sul” com apenas Pessoa 2. O compositor de Pessoa 2 estava vazio. Voltar retornou à caixa da Sul e depois à ficha da Sul. O registro de abertura foi Norte, Sul, com zero reaberturas da Norte e zero envios. A sessão, o diretório e o estímulo de chegada foram simulados. O emulador permaneceu em modo avião. Montagem interna de QA com SHA-256 `529888d64799a833584eff76b8c93646e4c66a9aa2b83e56e1f51f19f2a4b189`. Entrega FCM, processo frio e aparelho físico permanecem como aceites separados.


## 04/12/2026 — Integração local para o próximo aceite

A fila de referência está em `98834c8f4acc` no checkout de planejamento. A branch `integration/041-local-dec04` reúne três pontas com ancestral comum `099065ada722` (0.0.40). Partiu de papéis/multivínculo `f0ebebdb2c56`, que já contém App Links `d9ff0b50c922` e o estudo de assinatura `eb9125b797a4`. Incorporou rolagem `fb8717866576` e depois push `6be40923d43d`. O merge do push preservou a verificação central de vínculo e página incompleta na ficha da empresa e a fixture SQL de moderação compartilhada. A declaração TypeScript trazida de `30f3af2` descreve o mesmo blob de implementação do assinador GET. O checkpoint de código é `432bd1cae827`.

A composição padrão conserva o empregador singular. A leitura plural exige `directory-v1` na prévia. O despachante requer o marcador `/etc/connect-android-push/ENABLED` e configuração própria. O delta de migrações automáticas a partir da 0.0.40 é vazio.

Passaram as tipagens mobile, chat-client e chat, 27 testes focados de rolagem, diretório, atendimento próprio e seleção de destinatários, e a prova da política de acesso em PostgreSQL local descartável. O próximo aceite deve verificar a continuidade de atualização e os App Links com a assinatura de distribuição, a sessão em Android físico, o toque em aviso de A após selecionar B e o efeito da revogação em mídia e Realtime. A ativação plural depende de coordenar leitura, aprovação e convites com a retirada do contrato singular da 0.0.40.


Updated21/11/2026. Pre-beta, not live. The hosted Connect Supabase development project is the default for normal tests; the ResiCheck principal is separate. Lucas will announce beta/live and perform the future wipe; no reset is authorized now.

Start with AGENTS, project-board.json and generated STATUS; the board is the only queue. ENTREGAS is the canonical routine.0.0.32 was delivered without a proven source commit; do not invent reconstruction guarantees for it.

Current0.0.33 Android/Web candidates share exact source f7156dd19cf7193fb906a34fc4f95bebca1b2ba2995ca2adfc53a22c1458cfae; APK cde1b78b392cdb2d76226fd50f5fa4fab705b8476f5a304f081fc2bcfdf860a9, Web 4d9612c2c6d031fbab293c0d59e1db080f322a2e81f004d5bbcb8539876a7b43. Authenticated emulator/browser image/removal/refresh/navigation checks passed. The missing original audio runtime image was restored from the verified private archive with no worker/Palworld restart; a new single synthetic audio smoke passed. A later native smoke played that existing audio without new upload. Credentials, session identifiers, user/tenant fixtures and payload evidence are not in this public tree.

APK private delivery and actual Connect Web33 publication/rollback preparation are verified; source closure uses only the curated delivery branch, never the unrelated local history or main. Physical phone/volume/silent-mode remain unverified and the physical resume report remains open. Do not repeat passed codec/pilot tests.

Spinon/Resicheck_Connect is intentionally PUBLIC and official. Do not change visibility or use the other Resicheck repository. All credentials, private instance bindings, signing keys and test receipts stay in approved private custody. Backend source here uses example identities and is OFF; see its README before preparing a private overlay. Client compiled source bytes are unaffected. Historical references use opaque hashes rather than identifying paths.

## Checkpoint local de fechamento - 20/11/2026

Fonte compilada preservada no commit `a0015b15113cdc298e21c9036c44d8ee014c6634`; metadados de entrega em commit separado. APK final no canal privado de QA, tamanho e SHA-256 conferidos por download integral; anteriores preservados. Reproducao nativa do audio sintetico ja existente passou no APK final no emulador API36 (AudioTrack e progresso visual), sem reenvio. Sem prova de audibilidade fisica, volume ou silencioso. Sessao propria encerrada. CSP and Web publication were subsequently completed as summarized below.

## Delivery checkpoint0.0.33 - 21/11/2026

Read [RELEASE-0.0.33.json](../../delivery/RELEASE-0.0.33.json) for public artifact hashes and a sanitized hosted-smoke result. Web33 is served at the Connect hostname, with only the authorized img-src blob addition. The APK remains in the private channel; no binary is released in this public repository. Normal image access remains restricted to the authorized test company. Private rollback backups exist; do not recreate or redeploy as part of a Git checkout.

The delivery branch contains only the curated checkpoint from public base34d1066. On resuming from another computer, compare its HEAD with the exact remote branch, then follow the candidate README and lockfiles. Compiled source graph matches all261 frozen files. Backend templates remain OFF/example-bound here; their private installed state is not reconstructed from historical receipts. No main-branch update is part of this closure. Physical resume/volume/silent-mode limitations remain open, and routine passed media/infra tests should not be repeated.

## Fechamento Git verificado - 21/11/2026

O checkpoint `721348700e3a58e9c90a5a8b0cea039ca66c129f` foi enviado a release/connect-0.0.33-final e conferido no remoto oficial; main permaneceu em34d1066. O clone baixado do GitHub manteve261 fontes byte-exatas; npm ci pelos dois lockfiles (sem scripts), project:check e typechecks mobile/chat-client passaram. Nao houve rebuild, novo APK, deploy ou teste de midia. Nao ha workflows/checks Actions associados ao checkpoint verificado. Esta nota de fechamento nao inclui recibos, identidades ou dados privados. Ao retomar, conferir o HEAD atual da branch remota, nao repetir o push nem o lote sem mudanca concreta. O relato fisico de retomada e demais limites continuam separados.

Proximo foco registrado: APP-266, administrador de vinculos por empresa, ja definido como primeira adicao apos0.0.33. Nenhuma implementacao ou concessao desse item foi iniciada neste fechamento. APP-261 continua dependente de evidencia fisica; nao confundir com regressao demonstrada no emulador.


## Hotfix0.0.34 em fechamento -21/11/2026

Base75ffb5d,branchrelease/connect-0.0.34-hotfix. SomenteAPP267 e adapters34;APP266 em outro checkout,nao integrado. Diagnosticos/recibosQA fora do bundle/checkpoint.1PNG real Android passou com1mensagem e abertura pelo outro papel;2logouts locais204. Validar APK/Web34 e publicar conforme autorizacao,sem mudar backend,CORS/CSP ou escopo das imagens. Relatooriginal/fisico nao reproduzido.


## Gate final do hotfix 0.0.34 - 21/11/2026

Candidato assinado, nao liberado: fonte 772957977ac796e20bb325cb97e7504771407d53, APK SHA-256 6005a1626314d6046218f12667b0865a7f7cc35db78651cd37eeef335a87c2e1 (46.933.504 bytes), versao 0.0.34/build34. Assinatura, inspecao de pacote, upgrade 33 para 34 e login normal passaram no emulador API36. O gate de imagem FALHOU no proprio APK: selecao direta da PNG sintetica voltou ao chat, sem revisao nem erro visivel, inclusive com observacao limitada posterior. Nao houve clique em Enviar imagem, reenfileiramento ou alteracao do backend. Rascunho sintetico permaneceu ate ser descartado explicitamente no encerramento do teste.

Uma unica comparacao dirigida, sem recompilar, reutilizou o APK de diagnostico offline ja existente no MESMO AVD novo: DocumentPicker real, leitura, copia privada, cabecalho, dimensoes e revisao passaram com a mesma PNG de84 bytes. Auth/chat eram fixtures; sem permissao INTERNET. Isso distingue o candidato final da prova offline, mas NAO demonstra a causa nem resolve a falha do final. Logs de erro JavaScript do processo final nao mostraram excecao pertinente. Nao atribuir a falha a credencial, arquivo, timeout120s ou lifecycle sem prova.

Web34 exportou e passou smoke Chrome desktop/tela pequena com a CSP publicada atual; isso nao comprova envio hospedado ou Android. O clone limpo local manteve262 fontes byte-exatas; lockfiles offline, project:check e typecheck mobile passaram. Regressao funcional final, Drive34, deploy e push permanecem pendentes. A Web33 e o APK anterior permanecem como entrega vigente; nao substituir pelo candidato bloqueado. APP266 nao foi incluido.

Sessao propria de QA saiu pelo fluxo normal para a tela de login (HTTP nao observado neste APK sem diagnostico). Pacote, PNG, processos e AVD novos de teste foram removidos; serial e PID ausentes. Emulador original e servicos preservados. Nenhuma prova em aparelho fisico. Proximo passo: diagnostico focal da divergencia entre o retorno do picker no candidato final e a composicao de depuracao, preservando guardas; congelar eventual correcao antes de novo candidato, sem repetir infra/audio.


## APP267 - causa e candidato corrigido,21/11/2026

A auditoria do seletor no APK intacto reproduziu o retorno sem revisao em36s,sem exceder120s e sem envio. Uma variante local de diagnostico preservou1436 entradas nativas do APK e registrou apenas fases/metadados sanitizados:resultado nao cancelado,1content URI do provedor Android Downloads,84bytes lidos/copias privadas,preparacao pronta;depois a conversa era encerrada. O segundo recorte demonstrou o timer de acesso acordando7,1s atrasado e tentando iniciar uma prova cujo prazo de5s ja havia vencido2,1s antes. Nao era prova de recusa do servidor nem falha do PNG. A hipotese de limite512bytes nao se confirmou e esse limite NAO foi alterado.

Correcao local:pausa da checagem somente na fronteira nativa coberta de selecao externa,retorno exigindo nova prova de acesso limitada antes da prontidao/levantamento da cortina. Timer atrasado durante exibicao continua fail-closed. Cancelamento local do head-read nao imita negativa de autorizacao;falha real,projecao de outro escopo e timeout permanecem fechando o dono capturado. Contas,conversa,leases,RLS,Storage,MIME,bytes de midia e backend nao foram ampliados. A permissao de audio segue o caminho anterior.6casos de lifecycle e2de cancelamento do head passaram;um caso novo falhou antes do ajuste e passou depois. Typecheck aprovado. Sem prova fisica.

Fonte congelada dea3d6fef96b297b9532411faf6aa76e724bf1b5;mesmo bump0.0.34/build34(ultima entrega33). Candidatos34 anteriores nao distribuidos foram preservados,sem sobrescrever historico. MetroAndroid34 limitado a2workers;apos OOM na tentativa paralela,builds sequenciais. O build49s,assinatura e inspecao estatica passaram no novo APK e35e66f47f816c0a2f67524ac201534d78a00527b34e88d53a2f3b9d64825358. O teste funcional do artefato corrigido ainda e o gate,nao substituido pelos testes locais. Nenhum diagnosticoQA entrou no bundle final.

A tentativa de iniciar publicacaoWeb foi negada pela revisao automatica ANTES do despacho,por exigir autorizacao explicita enquanto o gateAndroid estava falho. Historico conferido;nao houve nova evidencia de aprovacao de entrega incompleta e nao houve retry nem canal alternativo. AWeb33 permaneceu servida,sem upload/login/deploy dessa tentativa. Reavaliar somente com fato material novo(gate corrigido aprovado)ou confirmacao realmente necessaria. APP266 e APP268 permanecem fora do hotfix.


## Hotfix 0.0.34: artefatos verificados - 21/11/2026

Fonte compilada `dea3d6fef96b297b9532411faf6aa76e724bf1b5`, fingerprint `c57a799ac3fba9f7980b49e48e9a3e8ad5d3b76f0c3de990d1e7ae805c6dd6aa`. APK final `e35e66f47f816c0a2f67524ac201534d78a00527b34e88d53a2f3b9d64825358`, 46.933.504 bytes, assinatura e instalacao nova no emulador API36 conferidas; nao confundir o rotulo antigo do roteiro com upgrade final. O seletor real voltou a revisao apos17s no sistema; retorno/reabertura/descarte preservaram rascunho e arquivo. Um unico comando de envio, recuperado pelos mesmos IDs apos espera, produziu uma mensagem visivel e aberta/ampliada pelo outro papel. Dois logouts UI; HTTP nativo nao observado. Recursos proprios do emulador foram encerrados/removidos. Sem teste fisico.

Web0.0.34 esta servida no dominio Connect com export `d0fe898460040b8f0033093e8a488d95f4a45f64d6daa664c0dcdecd84994198`, HTTPS, JS/index conferidos e CSP atual inalterada. Um upload e um send aceito; conferiu a mesma tentativa apos resposta transitoria, sem reenvio. A imagem existente abriu no destinatario com descritor/hash/84bytes e16x16 verificados; inbox utilizavel, zero erros CSP/JS. Cinco sessoes proprias desta rodada Web encerradas com logout local204. Rollback real paraWeb33 foi exercitado nas falhas do roteiro, antes da verificacao final positiva; anteriores preservados. O publicador foi corrigido para raiz ja escopada ao Connect e aguarda visibilidade do arquivo sem reupload. Residuou apenas uma copia inerte do JS em subpasta redundante,sem index novo nessa pasta;nenhum dado removido.

Nao houve mudanca no backend/VPS/Supabase/CORS/CSP, audio ou projeto principal. APP266/APP268 ficam separados. Provas locais antigas de cancelamento/confirmacao tardia foram reaproveitadas;nao houve bateria de infra. Ver [manifesto34](../../delivery/RELEASE-0.0.34.json). Git curado ainda aguarda push/ref/SHA;nao declarar lote totalmente fechado antes desse readback.


## Fechamento Git 0.0.34 - 21/11/2026

Checkpoint publicado `46c369a47d4a588c04a520a11d42dbf03e31cdc8` na branch `release/connect-0.0.34-hotfix` do remoto publico oficial. Clone novo baixado do GitHub:262 fontes byte-exatas ao candidato,restauracao offline pelos dois lockfiles sem scripts,project:check e typecheck mobile aprovados. Sem workflows versionados;consulta de runs por commit retornou vazio(no filtro PR suportado pela ferramenta). Main permaneceu em34d1066709ccc862c1234c575d96675ac1c3b86f. Estas notas finais nao alteram a fonte compilada dea3d6f nem geram build/deploy;conferir o HEAD remoto atual ao retomar. Nenhum binario,identidadeQA,credencial,recibo privado ou Drive privado neste checkpoint.


Proximo foco de fila APP268 registrado somente como planejamento de retomada,apos fechar o hotfix. Nenhuma implementacao desse recorte integra APK/Web34;APP266 permanece em checkout independente. Confirmar chegada ao historico nas duas superficies antes de medir rolagem. M33 e roteiro,nao prova dos itens novos.


## Fechamento 0.0.35 - 22/11/2026

Lucas autorizou seguir com APP269/270 apos prova conectada Android. Branch release/connect-0.0.35-image-hotfix sobre release0.0.34 c61f8e279974dc76339eab148957f6eb3c5887e1. Ver docs/testing/IMAGENS-0.0.35.md. APP266/268 fora; backend/seguranca intactos;gates Android/Web/Git separados. Sem dados de QA,provas de sessao,logs privados,chaves ou binarios no checkpoint. Nao marcar entregue antes dos gates.


### Candidato final e publicacao - 22/11/2026

APK unico0.0.35/build35 assinado e upgrade34->35 passaram noAPI36. Seletor real: primeira selecao nao abriu revisao; sem alterar o APK, confirmou-se Downloads naUI e a selecao seguinte passou, sem alegar causa da primeira falha. PreviewJPEG1653KiB,OriginalPNG2017KiB,voltar/reabrir/descartar e About35 passaram;original do provedor preservado e recursos proprios removidos. Logout normal naUI observado,sem evidenciaHTTP no release.

Web35 publicada somenteConnect,HTTPS/index/JS/assets/CSP exatos;index/assets34 conservados para rollback. Chrome local desktop/390px e smoke hospedado de picker/previewJPEGreal1691826B1664x1239/hashigual aoAndroid,Original/voltar/reabrir/descartar passaram,zero uploads/sends novos e zero errosCSP/page. A navegacao de conta do roteiro usou rotuloAndroid em vez de Minha conta daWeb e falhou; o browser efemero foi fechado sem confirmar logout dessa nova sessaoQA. Essa pendencia permanece registrada,sem acessar sessao anterior,token ou revogacao administrativa;expiracao nao verificada. Nao apresentar o teardown como passado nem repetirAuth para compensar. Nenhum defeito de produto nessa navegacao foi demonstrado.

Fontes:264arquivos byte-exatos em clone limpo,locks restaurados offline,typecheck/project:check passaram. Commit de fonte8da5e4995c767eabf418207db4eba9cfb60bde2d publicado e ref verificada;notas finais nao alteram bytes compilados. Manifesto em delivery/RELEASE-0.0.35.json discrimina gates/limites. Nao houve novo teste de infraestrutura/audio ou mudanca de backend/permissoes/CORS/CSP.
