# APP-286 · Prova dos convites no pré-alfa do Connect

Uso manual, uma etapa por vez. Estes blocos **não** são migração. A instalação `20261216234048` já existe em `ibdlvlwdzmsrbqadrudb`. Nunca usar no ResiCheck original. Não há cadastro, confirmação, convite nem abertura ao executar os testes locais de preparação.

## Antes de criar caixas para a prova por clique

- Conferir a entrada e os dois destinos em leitura. Usar a mesma verificação do roteiro de entrega em `ops/connect-web/publish.py`, função `links_before`, sem acionar o publicador. GET anônimo na raiz e em `/v1/membership-invites/{staff,patient}/<uuid>/<uuid>`, sem enviar fragmento, convite ou identificador real. Cada caminho deve servir o mesmo índice com HTTP 200 direto. Preservar o caminho até o cliente interpretar o link. Não redirecionar para a raiz. Registrar separadamente a resposta pública e a da bancada.
- Conferir nas duas abas do destinatário a mesma origem HTTPS aprovada e a mesma candidata com o recurso de transferência. O endereço de loopback da bancada anterior não recebe cliques dos links oficiais. Não substituir a origem, desabilitar a validação nem publicar o adaptador de QA. Um índice fornecido por fixture de navegador prova apenas a navegação da bancada. Se faltar um percurso isolado autorizado, parar antes de criar caixas, enviar e-mails ou abrir a janela.
- A captura exige exatamente três identidades inéditas, ainda pendentes, uma por papel. Contadores históricos de uso e aceite em `status.READONLY.sql` não precisam estar zerados. Registrar a base antes da rodada e reconciliar por ticket.

## Antes de qualquer envio

- Exigir autorização da rodada para as três caixas e os três envios do cadastro, custódia exclusiva de QA, capacidade de ler cada mensagem e de encerrar as sessões. Verificar reservas e ausência de contas anteriores. Excluir remetente técnico, endereços pessoais, administrativos, reservados e de outros serviços. Não inferir posse por domínio. Parar se houver trial, custo ou alteração de plano.
- No conector oficial do proprietário, confirmar projeto, `../readiness.READONLY.sql` (13/13 corpos, 0/24 execuções, duas flags falsas, manutenção e recibos fechados) e `status.READONLY.sql` (0,0,0,0,0,0,2,1,0). Exigir ainda ausência de outra prova em curso. O pré-voo de **instalação** exige destino vazio e não se reaplica.
- Reservar em memória UUIDs v4 distintos para `<RUN>`, `<COMPANY>`, `<TICKET>`. Para `<M>`, `<F>`, `<C>` usar respectivamente 64 caracteres hex minúsculos do SHA-256 do endereço aprovado em minúsculas, UTF-8 sem espaços. Substituir apenas os marcadores por esses formatos no executor privado. Antes de escrever, conferir por leitura que o proprietário pode criar a fixture nas três tabelas, que os três UUIDs estão livres e que o procedimento de inativação da empresa está disponível. Não aumentar permissões se faltar acesso. Não salvar parâmetros, credenciais, URLs de confirmação, tokens, logs de rede ou capturas. Sem substituição os blocos de escrita falham fechados.
- Usar três contextos Web limpos, um por papel, com a candidata privada e o adaptador de QA abaixo. Confirmar o endereço de retorno homologado, o limite de envios e ausência de métricas/gravação de tráfego. Se o retorno usar a página pública, registrar a versão que de fato retornou. Não dar por provada a volta à candidata por causa de um login posterior.

### 1. Checar disponibilidade dos três destinos

Somente com os hashes das caixas aprovadas. Prosseguir apenas com `livres = true`. Uma conta anterior, mesmo desativada, impede reutilização neste procedimento.

```sql
with want(h) as (values ('<M>'),('<F>'),('<C>'))
select count(distinct h)=3 and bool_and(h ~ '^[0-9a-f]{64}$')
 and not exists (select from auth.users u join want v
   on encode(sha256(convert_to(lower(u.email),'UTF8')),'hex')=v.h)
 as livres from want;
```

### 2. Criar conta e observar as pendências

Em cada contexto, abrir **Criar uma conta** e usar credencial inédita sob custódia de QA. Um cadastro por caixa. Conferir recebimento e destino em cada caixa sem clicar. Se o provedor rejeitar, houver atraso, confirmação antecipada ou conta anterior, não reenviar automaticamente. A mensagem genérica do aplicativo não comprova criação. Em até 30 minutos, executar uma vez.

```sql
do $capture$
declare
  r constant uuid := '<RUN>';
  c constant uuid := '<COMPANY>';
  roster jsonb;
begin
  with want(who,h) as (values ('manager','<M>'),('staff','<F>'),('patient','<C>'))
  select jsonb_agg(jsonb_build_object('who',w.who,'actor',u.id,'digest',w.h))
    into roster from want w join auth.users u
    on encode(sha256(convert_to(lower(u.email),'UTF8')),'hex')=w.h;
  perform connect_invite_qa.capture(r,c,roster);
end $capture$;
```

Checar o recibo antes de liberar os cliques. Nunca repetir uma escrita cujo retorno se perdeu.

```sql
select count(*)=3 and count(distinct a.who)=3 and
  (select count(*)=1 from connect_invite_qa.events where run='<RUN>' and action='pending-observed') capturado
from connect_invite_qa.actors a where a.run='<RUN>';
```

### 3. Confirmar pelos três links e entrar

Conferir domínio e destino aprovados. Abrir somente a mensagem da rodada por papel. Confirmar no retorno, entrar explicitamente com senha e salvar o nome de teste. Manter a sessão de confirmação. Não substituir a sessão OTP por confirmação de administrador. A leitura abaixo exige, por papel, exatamente duas sessões atuais e distintas, uma OTP e uma por senha. Qualquer divergência interrompe a admissão. Não escolher por recência.

```sql
select a.who, u.email_confirmed_at>r.captured as confirmado,
  u.confirmation_sent_at=a.sent as mesmo_envio,
  count(distinct s.id) as sessoes,
  count(distinct s.id) filter(where m.authentication_method='otp') as otp,
  count(distinct s.id) filter(where m.authentication_method='password') as senha,
  exists(select from public.profiles where id=a.actor) as perfil
from connect_invite_qa.actors a join connect_invite_qa.runs r on r.id=a.run
join auth.users u on u.id=a.actor left join auth.sessions s on s.user_id=a.actor
left join auth.mfa_amr_claims m on m.session_id=s.id
where a.run='<RUN>'
group by a.who,a.actor,u.email_confirmed_at,r.captured,u.confirmation_sent_at,a.sent;
```

### 4. Somente após autorização de abertura

Uma transação para criar a empresa sintética reservada e admitir o grupo. Nenhum CNPJ nem empresa anterior. O servidor revalida a captura, o contato, os papéis e as sessões. Mantenha a operação de fechamento já preparada para o mesmo ticket. A falha da admissão desfaz também a fixture. Não abrir em paralelo com outra rodada.

```sql
do $admit$
declare
  r constant uuid := '<RUN>';
  c constant uuid := '<COMPANY>';
  t constant uuid := '<TICKET>';
  pairs jsonb;
begin
  if t in (r,c) or not exists(select from connect_invite_qa.runs
       where id=r and company=c for update)
     or exists(select from connect_invite_qa.windows where revoked is null)
     or exists(select from connect_invite_qa.actors a join public.memberships m on m.user_id=a.actor
               where a.run=r)
  then raise exception 'Escopo indisponível'; end if;
  select jsonb_agg(jsonb_build_object('who',a.who,'actor',a.actor,'sid',s.id))
    into pairs from connect_invite_qa.actors a
    join auth.sessions s on s.user_id=a.actor
    join public.profiles p on p.id=a.actor
    where a.run=r and (select count(*) from auth.sessions z where z.user_id=a.actor)=2
      and exists(select from auth.mfa_amr_claims m where m.session_id=s.id and m.authentication_method='password')
      and not exists(select from auth.mfa_amr_claims m where m.session_id=s.id and m.authentication_method='otp');
  if jsonb_array_length(pairs) is distinct from 3 then raise exception 'Sessões divergentes'; end if;
  insert into public.companies(id,name) values(c,'Connect QA '||r::text);
  insert into private.company_controls(company_id,state) values(c,'active');
  insert into public.memberships(company_id,user_id,role,state)
    select c,actor,'manager','active' from connect_invite_qa.actors where run=r and who='manager';
  perform connect_invite_qa.arm(r,t,pairs,600);
end $admit$;
```

Se uma emissão ficar sem confirmação na tela, consultar o recibo e fechar a janela. Não criar outro link por tentativa. Na rodada de 16/12 houve uma emissão sem aceite, já inutilizada pelo fechamento. Para retomar após corrigir a bancada, confirmou-se a mesma empresa sintética sem conversa, com um único gestor, nenhum aceite prévio nem outra janela aberta. Após saída local e novo login, as três sessões OTP permaneciam válidas. O proprietário revalidou o grupo e chamou apenas `arm` com novo ticket e os novos pares de sessão, sem inserir outra empresa ou alterar a captura. O bloco de primeira admissão acima não se repete. Após qualquer aceite, não reutilizar este caminho de retomada.

### 5. Prova Web em até dez minutos

Na bancada, chamar `prepareInviteQaBundle(bufferDoApp)` de `qa-routes.mjs` antes de servir a cópia privada em loopback. A função fixa o SHA-256 de cada entrada revisada. A base f1f88fc3bd78 tem quatro ocorrências por operação. A candidata 1ccce0921f33 tem cinco, incluindo a classificação da recusa. Só os nomes das duas operações mudam. Para testar a transferência entre abas, exigir a segunda montagem e SHA-256 de saída `25ec1f6d018fa1056bcf3386dce2b741059cd941fe5cf2d3d45d66a8a43f7dd2`. Nunca servir a variante fora do laboratório. Verificar a configuração pública do projeto dedicado. Não alterar a URL depois do pedido, mascarar a URL da resposta ou repetir a chamada na v1. O cliente rejeita uma URL de resposta diferente, mesmo em HTTP 200. Para o teste de equivalência, definir `CONNECT_QA_JS` com o caminho do arquivo original e executar `node --test qa-routes.test.mjs`. O resultado deve ter dois testes aprovados sem omissões. Manter o corpo, os cabeçalhos, as respostas reais e a validação de origem. Encaminhar somente o link produzido pelo controle de compartilhamento, dentro da bancada privada, sem usar e-mail de terceiros. Nunca registrar o fragmento.

No ensaio de clique, cada destinatário abre o link compartilhado em outra aba do mesmo perfil. Na aba com a sessão de senha já admitida, escolher **Empresas → Tenho um convite → Receber de outra aba**. Conferir o código, escolher a aba correspondente no link e voltar à sessão original para **Conferir convite recebido**. Nenhuma nova autenticação, cópia de código ou vínculo antes do aceite. A correspondência de sessão é exigida no servidor.

1. Reabrir a entrada de gestor, conferir nome da empresa e abrir **Equipe → Convidar funcionário**. Gerar e compartilhar uma vez. No contexto de cliente, o mesmo convite de funcionário deve ser recusado sem efeito. Distinguir recusa local de recusa pelo servidor, exigindo resposta do servidor para comprovar esta última. No contexto de funcionário, conferir papel, empresa e destinatário e tocar **Aceitar como funcionário**. Conferir o vínculo ativo antes de continuar.
2. Pelo contexto de funcionário, abrir **Convidar cliente**, gerar e compartilhar uma vez. Cliente confere o destino e toca **Aceitar como cliente**. Deve entrar sem aprovação adicional. Abrir a conversa da empresa e conferir o atendimento. Não tratar um link enviado como vínculo aceito.
3. Consultar o extrato abaixo. Exigir duas linhas, uma por tipo, ambas consumidas, cada uma com um evento de emissão e um de aceite. Conferir os três papéis e uma conversa. Se faltar resposta, reconciliar o mesmo identificador e encerrar em caso de dúvida. Sem nova emissão. Negativa funcional, TTL e fechamento são evidências distintas. Não prometer prova de expiração natural se houve encerramento antecipado.

```sql
select l.kind,l.used is not null as consumido,
  count(*) filter(where e.action='issued') emitidos,
  count(*) filter(where e.action='accepted') aceitos
from connect_invite_qa.links l join connect_invite_qa.windows w on w.id=l.ticket
left join connect_invite_qa.events e on e.link=l.id and e.ticket=w.id
where w.run='<RUN>' and w.id='<TICKET>' group by l.kind,l.used;
```

### 6. Fechar mesmo em falha ou prazo vencido

Não esperar por outra etapa. Se não souber se o ticket foi admitido, consultar a linha da rodada antes de decidir. A ausência de janela dispensa apenas o fechamento. O relógio do banco impede efeitos após o prazo mesmo desconectado.

```sql
select connect_invite_qa.close_window(id) from connect_invite_qa.windows
 where run='<RUN>' and id='<TICKET>' and revoked is null;
```

Antes de sair, conferir recusa da operação já encerrada e ausência de novo evento. Não criar outro convite. O aplicativo usa `/logout?scope=local`. Encerrar também a sessão OTP. Para cada uma das três identidades exclusivas, conferir que só há as sessões da rodada e usar [saída oficial do Auth](https://supabase.com/docs/guides/auth/signout) com escopo `others` no cliente QA autenticado antes de **Sair**, ou encerrar individualmente as sessões pelo fluxo oficial. Nunca extrair tokens do armazenamento. Não aplicar a contas existentes. Sem acesso ao encerramento, reportar pendência e manter a janela fechada. Um JWT emitido pode continuar válido até expirar.

```sql
select
 (select count(*) from connect_invite_qa.windows where run=r.id and revoked is null) abertas,
 (select count(*) from auth.sessions s join connect_invite_qa.actors a on a.actor=s.user_id where a.run=r.id) sessoes,
 (select count(*) from public.conversations where company_id=r.company) conversas,
 (select count(*) from public.memberships m join connect_invite_qa.actors a
    on a.actor=m.user_id and a.run=r.id and a.who=m.role where m.company_id=r.company and m.state='active') papeis,
 (select count(*) from private.membership_link_policy_v1 where enabled) flags
from connect_invite_qa.runs r where r.id='<RUN>' and r.company='<COMPANY>';
```

Exigir zero abertas, sessões e flags. Conferir também `status.READONLY.sql`, sem prazo pendente, link utilizável ou sessão. Após conciliar escopo e comprovar que todos os vínculos e participantes são desta prova, inativar apenas a empresa sintética pelo procedimento autorizado de encerramento de fixture. Preservar recibos, histórico e trilha. Não apagar contas ou alterar vínculos reais. Se a captura falhar, não há grupo no livro de QA. Conferir separadamente os três destinos previamente aprovados e registrar eventuais contas pendentes. O rollback do instalador é uma decisão separada da limpeza de uma rodada.

**Limites.** O percurso de convites não atesta uma criação real por CNPJ nem as entradas manuais de outras contas. Android permanece no Visual41, condicionado à execução permitida da candidata.
