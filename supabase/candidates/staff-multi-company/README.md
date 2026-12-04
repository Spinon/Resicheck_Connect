# Funcionário em duas empresas — ensaio local

Este recorte exercita a etapa de multivínculo proposta na revisão Astra de 02/12. Cada gestor responde pela equipe da sua empresa. A empresa de atendimento é escolhida explicitamente. A navegação por papel já tem checkpoint próprio. Áreas e grupos internos ficam para outra etapa.

## Contrato de partida

Referência do app Web/APK 0.0.40 em `099065a`. Fontes abaixo relativas à raiz.

| Operação | Contrato encontrado |
| --- | --- |
| Integridade | `supabase/migrations/20261106200713_connect_foundation.sql` define a chave primária de `memberships` em empresa, usuário e papel. O índice parcial `staff_one_active_company` exige um só vínculo ativo de funcionário por usuário. |
| Pedido | `20261109010823_connect_membership_read_homolog.sql`, em `private.request_staff`, bloqueia pedido em B enquanto A estiver ativa. A RPC pública recebe a empresa. O APK também aplica `staffRequestPolicy` em `apps/mobile/src/membership-host.ts`. |
| Aprovação e revogação | `private.approve_staff` exige gestor de B, conta alvo ativa e pedido pendente em B, e verifica a inexistência de outro empregador. `private.revoke_staff` já atua só na linha da empresa pedida, com gestor autorizado e auditoria. |
| Convite dirigido | Na fundação, `accept_staff_invite` verifica conta destinatária, segredo, prazo, emissor ainda gestor, empresa ativa e consumo anterior. A regra de exclusividade também está nessa função. |
| Link de convite da versão entregue | `packages/chat-client/src/membership-secret-link.ts` chama `accept_membership_secret_link_v1` com empresa e tipo esperados. A especificação do link secreto em `docs/product/CONVITES-SECRETOS-CANDIDATO-2026-11-18.md` descreve a ponte que aplica o efeito no vínculo. O ensaio inicial cobriu o convite dirigido. A seção «Convite de funcionário pelo link normal» registra a prova complementar da ponte e do cliente Web. |
| Leitura | `my_connect_memberships` já pagina os vínculos próprios por empresa e papel das empresas disponíveis. A caixa exige `connect_staff_inbox(p_company,...)`. Já `my_connect_staff_employer()` lê um único registro, inclusive quando a empresa está indisponível. Sem a unicidade, seu `SELECT INTO` poderia escolher qualquer linha. `packages/chat-client/src/staff-employer.ts` aceita um único empregador ou nenhum. O resolvedor do protótipo posterior, `apps/mobile/src/active-experience.ts`, também bloqueia dois vínculos ativos de funcionário. |

## Reproduzir

Na raiz do checkout, com o PostgreSQL 17 local usado pelo projeto:

```powershell
node supabase/candidates/staff-multi-company/test-local.mjs
```

O runner cria um cluster de loopback e encerra o processo no final. Instala a fundação e as definições de leitura pertinentes da revisão de referência. Sessões e identidades são sintéticas. As chamadas de produto rodam como `authenticated`. O fragmento de ensaio altera só as regras de exclusividade de pedido, aprovação e convite dirigido e faz a consulta singular recusar mais de uma linha. A chave composta, os locks de conta, RLS, grants, auditoria e o procedimento de revogação são reutilizados. O fragmento está fora de `supabase/migrations`.

O ensaio começa com o índice original e confirma a recusa do segundo pedido. Na transação de teste, o mesmo funcionário pede B duas vezes, continua sem acesso à caixa B até a aprovação do gestor de B, lê cada caixa por empresa e perde apenas A após a revogação. O gestor de A não pode aprovar ou revogar B. Um segundo funcionário aceita convites dirigidos em A e B e repete o aceite de B. O teste confere as transições e a quantidade de eventos. O rollback recompõe o índice, as definições das funções privadas e as contagens iniciais de vínculos e auditoria.

## Compatibilidade e checklist do lote integrado

- **Prova do leitor entregue em 0.0.40.** Rodar `node supabase/candidates/staff-multi-company/verify-legacy-reader.mjs` no checkout com a revisão pública `33cf3ea1f1f056daa536bffd751cd33c998a609c` disponível. O teste carrega o leitor diretamente do Git. No PostgreSQL 17 descartável, a conta de controle sem empregador recebeu apenas `state=none`. O funcionário da Norte recebeu exatamente `state=active`, `company_id`, `name` e `company_available` antes do pedido e enquanto a Sul estava pendente. A aprovação da Sul produziu SQLSTATE `P0001` na RPC singular; o leitor retornou `{ok:false}`. Na 0.0.40, `membership-host.ts`, em `memberPage`, traduz essa falha em empregador desconhecido e determina a prontidão pelo diretório separado. As caixas consultadas com empresa explícita retornaram duas conversas da Norte e duas da Sul, cada qual do escopo pedido. A sessão e o envelope RPC foram adaptados em processo para o teste. O APK entregue incorpora a origem HTTPS do projeto e a navegação desse binário não foi exercitada contra o cluster local.
- **Parar novas admissões após a primeira dupla.** Em uma transação local foram restaurados apenas os três escritores singulares de pedido, aprovação e convite. Um segundo pedido, a aprovação de um pedido já pendente e um convite para um segundo empregador foram recusados. Os vínculos e a auditoria permaneceram idênticos, o diretório continuou plural e a consulta singular continuou recusando a ambiguidade. O ensaio encontrou uma conta dupla e deixou o índice ausente. Para a troca definitiva, bloquear todos os escritores pertinentes, conferir sob o mesmo bloqueio a contagem de usuários agrupados por `user_id` com mais de uma linha `role='staff' and state='active'` e só reinstalar `staff_one_active_company` se a contagem for zero. A decisão sobre quais vínculos conservar cabe aos responsáveis. O ensaio cobre os três escritores da fixture; a conferência de outros escritores administrativos segue no checklist.
- Manter o índice e os escritores da 0.0.40 em operação durante a preparação. Validar o próximo leitor plural, inclusive empresa indisponível, seleção de empresa de atendimento, troca e retorno com perda de vínculo. Uma resposta de erro da consulta singular impede a escolha arbitrária e ainda deixa o cliente antigo incapaz de operar normalmente com dois empregadores.
- Conferir o corpo efetivo do aceite por link, os caminhos administrativos que podem ativar vínculos e os respectivos recibos. Compor o bloqueio do atendimento próprio já desenvolvido e comprovar sua leitura negada nas duas experiências quando cliente e funcionário coincidirem na empresa.
- Antes do primeiro segundo vínculo real, estabelecer como o serviço assegura que contas elegíveis só usam clientes compatíveis (ou uma atualização mínima coordenada em todos os alvos). Um seletor visual ou uma flag só no APK é insuficiente. Só então promover os escritores e o índice de forma coordenada.
- **Aviso atrasado.** Com um aviso de A pendente, trocar explicitamente para B e tocar o aviso de A. B deve continuar selecionada e visível, sem voltar a A, mostrar conteúdo de A, mover o rascunho ou enviar para outra conversa. Repetir com o vínculo A revogado. Critério registrado para a integração; transporte de push fora deste ensaio.
- **Reversão.** Antes de qualquer vínculo duplo, reverter a transação restaura a regra original. Após duplos válidos, fechar novas admissões e manter leitura e revogação por empresa. Só recriar o índice quando a contagem de usuários com mais de um vínculo ativo de funcionário for zero. Preservar os vínculos e a auditoria durante a transição.

Aceite ainda pendente em Web/APK com sessão real, troca com conversa aberta, link secreto e catálogo integrado de moderação. A medição local não cobre o Supabase hospedado, JWT real ou compatibilidade de instalação com os proprietários hospedados.

## Cliente Web de teste — 4 de dezembro

A composição interna `createActiveExperienceWebRoot('directory-v1')` habilita a leitura paginada de `my_connect_memberships` para a sessão atual. O seletor aguarda o fim da paginação e oferece as empresas disponíveis com papel funcionário ativo. O limite local continua em 1.000 linhas. Falha de leitura ou excesso de linhas impede a seleção. Uma empresa indisponível no diretório não é destino de atendimento. O modo padrão conserva a consulta singular e a paginação manual. O pedido e a aprovação seguem sujeitos às regras do servidor instalado.

No Chromium local, uma conta sintética em Oficina Norte pediu vínculo com Oficina Sul. Durante a pendência, houve zero leituras da caixa de Sul. Após a aprovação na fixture, a ação **Trocar empresa de atendimento** percorreu Norte → Sul → Norte → Sul com duas conversas distintas. Cada rascunho reapareceu apenas na conversa original. Houve zero envios e zero consultas ao empregador singular no modo plural. O controle padrão fez uma consulta singular. A jornada usou o componente Web e o controlador de conversa reais com transporte de sessão e RPCs simulados. O ensaio PostgreSQL da seção anterior cobre a autorização de pedido e aprovação separadamente.

Regressão do diretório: `node --experimental-strip-types --test apps/mobile/tests/staff-companies-directory.test.ts apps/mobile/tests/active-experience.test.ts`. A fixture inclui 11 linhas em duas páginas, pendências, falha na segunda página e a composição singular.

## Cliente Android de teste — 4 de dezembro

`createActiveExperienceAndroidRoot(config, fetcher, 'directory-v1')` habilita o diretório plural na composição interna. A opção omitida mantém o contrato singular. O seletor compartilha a tela de escolha da Web. A ação **Trocar empresa de atendimento** usa a proteção de saída do chat para guardar o rascunho antes de sair.

Emulador Android API 36 com a interface de atendimento e os controladores do candidato. Uma conta sintética tinha vínculo ativo nas oficinas Norte e Sul e pendente na Leste. O seletor ofereceu Norte e Sul. A tentativa de abrir a caixa Leste pelo controlador foi recusada antes de chamar a RPC de caixa. O percurso Norte → Sul → Norte → Sul abriu respectivamente Pessoa 1, Pessoa 2, Pessoa 1 e Pessoa 2. O primeiro compositor de Sul estava vazio e os dois rascunhos voltaram apenas na conversa original. O transporte registrou quatro aberturas para os pares corretos de empresa/conversa e zero envios. Sessão, vínculos e RPCs foram simulados localmente.

Continuam pendentes o aceite do convite pelo link normal e a revogação do vínculo com a conversa aberta enquanto a outra empresa permanece válida. A prova combinada do bloqueio do próprio atendimento também aguarda a composição dos candidatos. Manter a ativação coordenada com o servidor e com a atualização dos clientes antigos.

## Revogação com a conversa aberta — prova Web local

O gestor de Norte revogou o vínculo pela RPC `public.revoke_staff` enquanto o funcionário tinha a conversa aberta, a prévia de uma mensagem visível na caixa e texto no compositor. Antes da correção, a recusa retirava o chat, mas a tentativa automática de restaurá-lo descartava o diretório recém-lido, inclusive Sul. A correção conserva a recarga normal dos vínculos e reserva a reconexão para falhas sem recusa definitiva.

No Chromium, a tela retirou cabeçalho, prévia, histórico e compositor, o cache de mensagens da conversa foi descartado e o rascunho ficou vazio. A rodada com prévia observou esse estado 10,145 s após iniciar a revogação. Houve uma leitura da conversa recusada pela RLS e zero consultas automáticas a Sul. Depois de escolher Empresas → Oficina Sul → Conversas, o funcionário leu a mensagem de Sul com o compositor vazio.

A janela vem da checagem de acesso já existente em primeiro plano (intervalo de 10 s, timeout de 5 s). A medição é de uma rodada local. A atualização depende de a aplicação executar a checagem. Esta prova não cobre execução suspensa pelo sistema ou entrega instantânea por notificação.

Reprodução na raiz do checkout, com PostgreSQL 17, dependências mobile, Edge e Playwright disponíveis ao Node:

```powershell
node supabase/candidates/staff-multi-company/open-chat/bundle.cjs
node supabase/candidates/staff-multi-company/open-chat/verify.mjs
```

O teste cria e encerra um PostgreSQL descartável em loopback. A decisão de leitura usa RLS e papéis reais do PostgreSQL; as identidades de sessão e o transporte HTTP são de teste. O adaptador local monta a prévia com mensagens visíveis ao funcionário e a caixa autorizada. O armazenamento físico do navegador, Android e o bloqueio do próprio atendimento em multivínculo continuam fora desta prova.


### Android e atendimento próprio — 04/12/2026

No emulador Android API 36, o atendente abriu a conversa de outro cliente em Norte, leu a mensagem e escreveu um rascunho. A fixture confirmou uma página em cache antes da retirada. O gestor executou `public.revoke_staff` pela própria sessão sintética no PostgreSQL 17 descartável. Em primeiro plano, a checagem periódica recebeu uma negativa definitiva. A tela perdeu cabeçalho, histórico, prévia e compositor. O controlador descartou o rascunho e a página de Norte. O contador de leituras de Sul ficou em zero até a escolha em **Empresas**. Depois da escolha, o atendente abriu o histórico legítimo de Sul com o compositor vazio.

O ensaio integrou a regra SQL candidata de `chat-dual-role/install.sql`. Uma conta cliente de Norte e de Sul solicitou o papel de funcionário em Norte e o gestor aprovou. O banco ocultou a conversa e as mensagens próprias em Norte, permitiu ler as mensagens de outro cliente em Norte e preservou o atendimento próprio em Sul como cliente. Na interface Android, a conta com papel duplo em Norte abriu a entrada Cliente e o detalhe da empresa: ambos omitiram **Meu chat**. A caixa de funcionário omitiu o próprio atendimento e permitiu abrir o de outro cliente.

A navegação, o compositor e a checagem de acesso são do cliente Android. RPCs, transações e políticas de linha foram executadas em PostgreSQL real. A identidade da sessão, a projeção HTTP da caixa recente e a decisão de moderação são de fixture. O cache usa o controlador real com armazenamento em memória. Esta prova cobre o aplicativo em primeiro plano; execução suspensa, armazenamento físico e aparelho físico continuam fora do aceite.

O driver em `open-chat/android.mjs` só aceita o AVD descartável Connect_Demo_API36 em emulator-5588. Ele abre um PostgreSQL local e conecta o Android a um servidor em loopback; o aparelho só pode pedir leituras da fixture. A ação do gestor entra separadamente por stdin no computador. Para reproduzir, gere o bundle com `node supabase/candidates/staff-multi-company/open-chat/bundle.android.cjs` e use o shell interno de QA com Hermes e assinatura de debug. Na raiz do checkout:

1. Execute `node supabase/candidates/staff-multi-company/open-chat/android.mjs`, espere `READY` e abra o app de QA. Rode `python supabase/candidates/staff-multi-company/open-chat/ui-android.py north`.
2. No processo Node, digite `revoke`. Rode o driver Python com `closed`, digite `check` no Node e aguarde `CLOSED`. Rode o driver com `south` e encerre o Node com `finish`.
3. Para a dupla função, inicie o mesmo Node com `--dual`, espere `READY`, reabra o app na sessão sintética e rode o Python com `dual`. Encerre com `dual-done`. Cada execução usa cluster isolado e retira a ligação de loopback.


### Convite de funcionário pelo link normal — 04/12/2026

No Chromium, o gestor de Sul abriu Empresas, escolheu Sul e criou o convite de funcionário. O compartilhamento de QA guardou o link somente em memória para abrir a rota normal em outro contexto de navegador. A conta funcionária começou com apenas Norte. Abrir o convite mostrou Sul para conferência; o banco ainda tinha zero vínculos da conta em Sul. Após **Aceitar como funcionário**, Norte e Sul apareceram na interface. Reabrir o mesmo link e confirmar novamente retornou sucesso. O PostgreSQL manteve uma linha em cada empresa, um evento de consumo do link e um evento de auditoria do vínculo. Nenhuma caixa de atendimento ou conversa foi consultada ou aberta.

A fonte privada original `supabase/candidates/membership-secret-links/links.LOCAL.sql` conferiu com o SHA-256 registrado em `validation.json`, `4a725adcf8fd4df215512fc9014ec0dad2f10ab740569ff62d807f9cb2b89bd8`. A ponte `membership_link_effect_v1` delega o vínculo de funcionário a `private.accept_staff_invite`. O modo de QA altera esse helper no ensaio descartável. O ensaio preservou os controles de emissão e confirmação.

O cliente do candidato com a capacidade desligada antes aceitava o segundo empregador se o banco já estivesse no modo plural. A revisão passou a usar a política existente de empregador na tela de convite. Nos dois catálogos locais (singular e plural), a interface informou a restrição e fez zero chamadas de aceite ao detectar outro empregador. No controle anterior à correção, o próprio banco singular já recusou o segundo empregador. Uma instalação antiga da 0.0.40 não contém a guarda nova de interface; a retirada da unicidade no servidor continua condicionada à atualização coordenada dos clientes e dos demais escritores.

Reprodução na raiz do candidato com PostgreSQL 17, Playwright e Chromium/Edge disponíveis:
```powershell
node supabase/candidates/staff-multi-company/open-chat/bundle.cjs --invite
node supabase/candidates/staff-multi-company/invite/verify.mjs <caminho-do-arquivo-links.LOCAL.sql>
```

O driver verifica o hash antes de instalar SQL, inicia um cluster de loopback por cenário e os encerra ao final. As funções de emissão e aceite, o índice legado e a auditoria são reais. O navegador usa sessão, transporte e compartilhamento de QA, com a navegação restrita ao bundle local. Esta rodada exercitou a Web e os testes do contrato comum de convites; a abertura do link pelo Android instalado fica para a rodada nativa.

### APP-016 — atendimento próprio e novo pedido após revogação

O cliente considera todos os papéis da empresa antes de oferecer, selecionar ou restaurar a conversa própria. Se a página termina entre cliente e funcionário, a seleção aguarda os vínculos restantes e a restauração lê a página seguinte. A caixa de funcionário conserva os atendimentos de outros clientes. A busca indica quando o vínculo de funcionário foi revogado e desabilita o pedido.

Teste local pela API de navegação e pelos componentes compartilhados de Web e Android, com transporte sintético. Em Norte havia cliente e funcionário ativos. Em Sul havia cliente ativo e funcionário revogado. O Chromium mostrou a entrada de atendimentos de Norte e o chat próprio de Sul, omitiu o chat próprio de Norte e apresentou o motivo da revogação em Sul, com o pedido desabilitado e zero chamadas de escrita. No controlador, a restauração de Norte foi recusada e a de Sul funcionou nas composições singular e plural. Não houve execução nativa nesta revisão.

Regressões reproduzíveis: `node --test apps/mobile/tests/own-chat-membership.test.ts apps/mobile/tests/staff-companies-directory.test.ts apps/mobile/tests/membership-invite-flow.test.mjs`. A capacidade plural continua desligada na composição padrão.
