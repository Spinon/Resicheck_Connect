# Recuperação de senha contra Auth real local (APP-024)

Exercita o provedor, a fronteira HTTP, a Web exportada e um APK de bancada do Connect com o GoTrue, o PostgreSQL e uma caixa de e-mail descartáveis. Tudo em loopback, com contas `@example.test`. Senhas e chaves são aleatórias a cada execução. Não usa o projeto hospedado.

Portas: 56325 (SMTP), 56330 (Web), 56331 (Auth) e 56332 (modelo de e-mail) e 56333 (entrada do emulador).

1. Compilar o [GoTrue](https://github.com/supabase/auth) com `go build`. A última execução usou `59ac1a40e42d`.
2. Criar um PostgreSQL vazio em `127.0.0.1`, aplicar `hack/init_postgres.sql` do GoTrue e rodar `auth migrate`.
3. Definir `CONNECT_QA_GOTRUE` com o caminho do binário e `CONNECT_QA_AUTH_DB` com a URL desse banco. O script recusa banco fora de loopback.
4. Servidor: `node --experimental-strip-types --test tests/password-reset-qa/auth.test.mjs`
5. Tela Web: exportar com `npm --prefix apps/mobile run web:export` e rodar `node tests/password-reset-qa/web.mjs output/connect-web-local [PASTA_DE_CAPTURAS]`. `CONNECT_QA_PLAYWRIGHT` pode indicar o módulo do Playwright.

Na tela, os dados de negócio respondem 503 de propósito. Só o Auth é real.

## Emulador Android

`node tests/password-reset-qa/android.mjs`, com `CONNECT_QA_ADB` apontando para o `adb`, conduz um APK já instalado. `CONNECT_QA_SLOW=2` dobra as esperas em emulador sem aceleração. O script apaga os dados do app `com.resicheck.connect.pendingonlinephone` no aparelho conectado: usar só em emulador descartável.

O APK é montado numa cópia do repositório fora do checkout, com mudanças que **nunca** podem entrar no produto: configuração pública e Firebase fictícios, `fetch` do Supabase desviado para `http://10.0.2.2:56333`, HTTP sem TLS liberado no manifesto e em `connect_basic_text_network.xml`, e assinatura descartável.

Em 27/12/2026 passou na composição 0.1.4 build 54, API 30 x86_64: pedir o código, sair do app e voltar, código errado, encerrar o app e usar Já tenho um código, senha fraca, troca, recusa da senha antiga e entrada com a nova. Em duas execuções, o primeiro toque em Esqueci minha senha após abrir o app não teve efeito. Não se repetiu em 5 tentativas isoladas do mesmo botão, e a causa não foi confirmada. O script repete o toque e registra quando isso acontece.

Não prova aparelho físico, APK oficial assinado, TLS, uso com o teclado aberto, leitor de tela, preenchimento automático nem entrega real de e-mail.
