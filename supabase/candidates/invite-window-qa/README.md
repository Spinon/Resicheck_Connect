# APP-286 · convites no laboratório desconectado

Esta prova roda só no laboratório efêmero de QA. Não faz parte das migrações. Não há modo de apontar o controlador para outro banco ou habilitar convites no pré-alfa. O preparador e o executor administrativos de novembro continuam exigindo suas aprovações originais.

## Preparação

- Usar o laboratório privado do Connect com PostgreSQL 17, GoTrue sem confirmação automática, SMTP de captura em loopback e PostgREST. Banco descartável sem rede externa, no motor de QA da distribuição WSL dedicada. Esquemas expostos pelo PostgREST local `public,qa286`. Criar `qa286` vazio sem acesso de anônimo ou autenticado antes da prontidão. Não carregar dados compartilhados.
- A instalação de referência v1 deve estar fechada e corresponder a `pins.json`. Os valores são impressões do catálogo para identificar a versão do laboratório. Os corpos de emissão e aceite de referência ficam intactos. O módulo prepara cópias de teste no esquema isolado, sob o mesmo papel sem login. Só essas duas operações recebem execução temporária. A política normal deve continuar desligada.
- Cadastrar pela interface as três identidades fictícias em `example.invalid` de `window.LOCAL.sql`, clicar nos links capturados, entrar e salvar os nomes. Sem cadastro da empresa real. A fixture cria a empresa e a gestão inicial. Uma segunda sessão do gestor serve exclusivamente para provar recusa.

## Execução do ensaio

O orquestrador privado da bancada faz a ponte em memória. Não registrar tokens, URLs, conteúdo de e-mail ou a lista de reservas. A URL da aplicação é interceptada no navegador antes de qualquer requisição externa.

1. Instanciar `Window(sql, docker, db)` dentro do namespace isolado do banco do ensaio, com a função local de execução SQL do laboratório e o Docker do motor dedicado. A verificação de rede, rótulo e nome é obrigatória. Fornecer ao `prepare` do probe os tokens obtidos no login real do formulário (mapa por nome local), a lista privada de reservas existente e prazo de 1–600 s. O executor da bancada, fora do cliente, escolhe e fixa os participantes e as sessões. A prova usa identificadores novos, uma empresa fictícia e três endereços de laboratório exatos. Não há concessão por domínio de e-mail.
2. O probe ensaia rollback da abertura, troca indevida dos atores e abertura válida. Rodar `denials` com a sessão adicional independente. A ponte aponta apenas as duas operações de emissão e aceite para o perfil PostgREST `qa286` via `Content-Profile`. O perfil padrão fica fechado. A API do laboratório tem os mesmos argumentos e retornos da v1, com admissão própria, exigindo a política global **desligada**. É uma prova do desenho de QA, sem autorização para instalar no pré-alfa.
3. Pela Web, atualizar vínculos, abrir a empresa e emitir o convite de funcionário. Transferir o link em memória. Destinatário usa Tenho um convite → Conferir empresa. Conferir a recusa de outro destinatário pelo probe antes do aceite certo. Após aceitar, usar Ver minhas empresas, abrir a ficha e emitir convite de cliente. Repetir a conferência, observar a empresa padrão do cliente e guardar só contagens.
4. `verify_end` testa repetição da mesma requisição, aguarda a reversão automática e verifica novamente a recusa e as contagens. O relógio do banco limita o uso mesmo que o supervisor falhe. A thread do laboratório marca o recibo e recolhe os acessos. Em saída antecipada chamar `window.close()` em bloco de finalização. Se o processo morrer, a remoção física das concessões depende da finalização da bancada. Não há agendador instalado no banco.
5. Encerrar sessões da interface e destruir exclusivamente o banco e contêineres efêmeros do ensaio. A restauração conserva vínculos, eventos e conversa até o descarte.

A rotina foi desenhada para testar o contrato isoladamente. Não transportar os identificadores de laboratório nem expor o esquema em ambiente compartilhado. Uma eventual janela administrada exige decisão separada, revisão das reservas e da procedência da empresa, prazo fixo, auditoria e prova de fechamento independente do processo condutor.
