# Conta única por CPF em servidor local (APP-007)

Exercita o cadastro com PostgreSQL, GoTrue e PostgREST reais e descartáveis, em loopback, com pessoas `@example.test` e CPFs sintéticos. Não usa o projeto hospedado e não prova Android.

O repositório não tem todas as migrações hospedadas. `stack.mjs` aplica as do cadastro pessoal e deixa de fora os trechos que dependem de análise de identidade, consulta de CNPJ e equipe. O Vault é um substituto simples. As funções de cadastro são conferidas pelos hashes que a própria migração de 14/12 exige. A última execução usou PostgreSQL 16. O hospedado usa o 17.

1. Definir `CONNECT_QA_PG_BIN` (pasta com `initdb`, `pg_ctl` e `psql`), `CONNECT_QA_GOTRUE` (binário do [GoTrue](https://github.com/supabase/auth) feito com `go build`, com a pasta `migrations` dele ao lado) e `CONNECT_QA_POSTGREST` ([PostgREST](https://github.com/PostgREST/postgrest/releases) 13).
2. Servidor: `node --test tests/unique-cpf-qa/server.test.mjs`
3. Tela Web: exportar com `npm --prefix apps/mobile run web:export` e rodar `node tests/unique-cpf-qa/web.mjs output/connect-web-local [PASTA_DE_CAPTURAS]`. `CONNECT_QA_PLAYWRIGHT` pode indicar o módulo do Playwright.

Na tela, as consultas de empresas falham de propósito, porque essa parte do banco não existe na bancada.
