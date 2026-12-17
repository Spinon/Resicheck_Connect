# Orientações do projeto

Nome provisório: ResiCheck Connect. Exemplos v0.2 e verde como padrão aprovados pelo usuário; direção visual em `docs/product/DIRECAO-VISUAL.md`. Aprovação visual não prova funcionamento/acessibilidade. Usar o logo ResiCheck somente após localizar/verificar o arquivo autorizado pelo usuário.

## Produto e autonomia

- Android primeiro; preservar a possibilidade de iOS. Web não substitui a validação Android.
- Primeira fase apenas cadastro, vínculos e chat: não desenvolver agenda, integrações externas ou IA antes de o app funcionar sem eles. Preparar só fronteiras para o futuro; dependências de funções futuras não bloqueiam o MVP de chat.
- Ler `docs/project/STATUS.md` e `project-board.json` antes de trabalho relevante. O board é a única fila atual.
- A base atual usa React Native, Expo e TypeScript. A fundação Supabase foi aplicada no projeto Connect, mas Auth positivo e transporte real do app continuam pendentes. Distinguir modelos locais, testes negativos, código compilado e funcionalidade conectada; não afirmar disponibilidade ou segurança de produção sem evidência.
- Avançar no trabalho local reversível autorizado. Contratação, contas, credenciais, instalação de software, publicação, compartilhamento e uso de dados reais exigem autorização correspondente.
- Preservar o ResiCheck e outros projetos. Reutilizar seus padrões de organização, sem copiar implementação nem regras de negócio.

## Desenvolvimento e testes

- Usar exclusivamente dados sintéticos. Nunca incluir documentos, identificadores, mensagens ou arquivos de pacientes reais em fixtures, logs, screenshots, Drive ou commits.
- Separar regras de domínio, acesso a dados e interface com contratos pequenos; evitar abstrações antecipadas e dependência de fornecedor nas telas.
- Testes principais ficam a cargo do assistente: regras, componentes, integração com autorização e jornadas no emulador. Ver `docs/testing/ESTRATEGIA.md`.
- Alterações de texto e documentação pedem só validação pertinente. Permissões, persistência, concorrência, anexos e autenticação pedem testes de integração reais.
- Nunca tratar mock, screenshot web, lint ou build bem-sucedido como prova de funcionamento Android ou isolamento de dados.
- Controle de informação por gestor, funcionário, paciente e ADM é prioridade da fundação, aplicado no backend e em todos os canais. Logs restritos, erros detalhados e discussões privadas de desenvolvimento nunca são conteúdo de usuário comum. Ver `docs/architecture/CLASSIFICACAO-E-PERMISSOES.md`.
- Funcionário tem inicialmente uma empresa; paciente pode ter várias e escolhe contexto após login. Não unificar históricos clínicos entre empresas. Telemedicina e decisões clínicas estão fora do escopo atual.
- Todos os funcionários aprovados veem todas as conversas dos pacientes da própria empresa. Paciente tem vínculo imediato e acesso só aos dados públicos gerais permitidos da empresa e ao próprio chat. Indicadores de atendente principal/última mensagem não são permissões; não inventar regras de desempate ou casos sem funcionário.
- Correção do usuário: convite válido enviado pelo gestor dá entrada direta ao funcionário, sem segunda aprovação. Só cadastro sem convite + busca/solicitação aguarda aceite. Validar segurança do convite sem acrescentar uma aprovação humana ao caminho direto; interpretações anteriores de espera nos dois caminhos estão superadas.

## Controle e entrega

- Registrar critérios de aceite, próxima ação e evidência no board. `done` significa o critério do item demonstrado; não implica produto pronto.
- Executar `npm run project:status` após alterar o board. Não editar STATUS.md manualmente.
- Antes de concluir uma fatia, executar `npm run project:check` e as verificações proporcionais ao comportamento alterado.
- Não commitar segredos, arquivos `.env`, chaves de assinatura nem binários gerados. Documentar limitações dos testes e bloqueios concretos.
- Entregas de teste precisam de versão, hash SHA-256, instruções curtas e evidência no mesmo lote. Drive serve para APK/assets sintéticos; não é o banco de chat.
- Requisitos R01–R48 estão incorporados ao board com fontes, dependências e marcos. Snapshots em `docs/research/` são fontes históricas, não filas paralelas. Aplicar gates por função/marco; documentação não prova implementação nem conformidade.

## Canais do Connect

Usar banco, dados, contas, pacotes e links separados para produção e homologação. Restringir os testes às pessoas autorizadas e identificar **Homologação** no arquivo e na interface dos próximos builds internos. Conferir o ambiente no artefato final antes da entrega. Nunca publicar um binário de teste. Ver [procedimento de entrega](docs/delivery/CONNECT-WEB.md#canais-e-instalacao-limpa).

## Publicação manual do Connect

- Usar [Connect Web manual](.github/workflows/connect-web.yml) em Actions → Run workflow na `main` de `Spinon/Resicheck_Connect`, com a versão e o SHA completo da fonte do lote. Começar por `validar`. Push não publica. Ver [procedimento e reversão](docs/delivery/CONNECT-WEB.md).
- Com o par aprovado, conferir o ambiente `connect-web` limitado à `main`, preparar o ZIP privado via `ops/connect-web/stage.py` e exigir sucesso de `conferir` antes de `publicar`. FTPS exclusivo de `public_html/connect/`. Nunca usar a raiz, conta principal ou VPS. Em falha parcial, conferir o estado e usar `reverter` com o mesmo manifesto.
- Promover Web e APK da mesma revisão e build juntos. Preservar configuração, ativos e índice anterior. Conferir HTTPS, versão no login, assinatura, hashes, acesso ao APK e notas e SHA remoto. Em falha parcial, suspender a entrega e restaurar o índice anterior verificado conforme o procedimento.
