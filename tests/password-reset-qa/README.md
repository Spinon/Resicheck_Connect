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

`node tests/password-reset-qa/android.mjs`, com um APK de bancada instalado. Como montar o APK, o que o ensaio prova e o que não prova: [`tests/android-qa`](../android-qa/README.md).
