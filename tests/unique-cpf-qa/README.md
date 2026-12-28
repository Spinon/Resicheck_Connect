# Conta única por CPF em servidor local (APP-007)

Exercita o cadastro com PostgreSQL, GoTrue e PostgREST reais e descartáveis, em loopback, com pessoas `@example.test` e CPFs sintéticos. Não usa o projeto hospedado.

O repositório não tem todas as migrações hospedadas. `stack.mjs` aplica as do cadastro pessoal e deixa de fora os trechos que dependem de análise de identidade, consulta de CNPJ e equipe. O Vault é um substituto simples. As funções de cadastro são conferidas pelos hashes que a própria migração de 14/12 exige. A última execução usou PostgreSQL 16. O hospedado usa o 17.

1. Definir `CONNECT_QA_PG_BIN` (pasta com `initdb`, `pg_ctl` e `psql`), `CONNECT_QA_GOTRUE` (binário do [GoTrue](https://github.com/supabase/auth) feito com `go build`, com a pasta `migrations` dele ao lado) e `CONNECT_QA_POSTGREST` ([PostgREST](https://github.com/PostgREST/postgrest/releases) 13).
2. Servidor: `node --test tests/unique-cpf-qa/server.test.mjs`
3. Tela Web: exportar com `npm --prefix apps/mobile run web:export` e rodar `node tests/unique-cpf-qa/web.mjs output/connect-web-local [PASTA_DE_CAPTURAS]`. `CONNECT_QA_PLAYWRIGHT` pode indicar o módulo do Playwright.

Na tela, as consultas de empresas falham de propósito, porque essa parte do banco não existe na bancada.

## Emulador Android

`node --experimental-strip-types tests/unique-cpf-qa/android.mjs`, com as mesmas variáveis do servidor e um APK de bancada instalado, percorre numa só instalação: criar a conta, abrir o link de confirmação do e-mail, CPF ausente, inválido e repetido, e recuperar a senha com código de 8 números, como no projeto hospedado. Ver [`tests/android-qa`](../android-qa/README.md).
