# APK oficial da 0.1.x

Como gerar e assinar o APK oficial num computador Windows que tenha o arquivo do Firebase e a chave definitiva. Só no fechamento do lote e com autorização. Para testar sem esses arquivos, usar o [APK de bancada](../../../../tests/android-qa/README.md).

Nenhum caminho local, senha, chave, `google-services.json` ou `INPUT.json` entra no repositório.

## Preparar

Usar um clone limpo do commit do lote, dentro da pasta `output` de outro clone limpo. Os scripts recusam qualquer outro lugar. Clonar com `git -c core.autocrlf=false clone`, para os arquivos ficarem iguais aos do repositório. Funciona no Windows PowerShell 5.1, sem instalar o PowerShell 7. Os comandos `npm run mobile:build:*` pedem o `pwsh`; usar os comandos abaixo no lugar. Precisa de Node 24, Python 3, JDK 17 e SDK Android com `platforms;android-36`, `build-tools;36.0.0`, `ndk;27.1.12297006` e `cmake;3.30.5`.

1. Rodar `npm ci --ignore-scripts` em `apps/mobile` e em `packages/text`.
2. Criar no clone `output/messaging39-candidate/owner.json` com `purpose` igual a `messaging39-candidate-clone` e `mainCheckout` com o caminho do outro clone.
3. Criar `connect-public-config.INPUT.json` nesta pasta, com `schemaVersion` 1, `projectRef`, `projectUrl` e `publishableKey` do Supabase do Connect. Só a chave pública é aceita.
4. Apontar `CONNECT_ANDROID_FIREBASE_CLIENT` para o arquivo do Firebase, `ANDROID_HOME` para o SDK e `JAVA_HOME` para o JDK 17. O script confere o SHA-256 do arquivo com `release-plan.PREPARED.json`.

No PowerShell 5.1, gravar os JSON com `Set-Content -Encoding ascii`, porque `>` grava em UTF-16.

## Gerar

```powershell
$C='apps/mobile/candidates/messaging39'
node $C/prepare-android.mjs --root $PWD --prepare-only
npm --prefix apps/mobile run prebuild:android
node $C/prepare-android.mjs --root $PWD --apply-native
node $C/prepare-web.mjs --root $PWD --prepare-only
node $C/check-prepared.mjs --root $PWD
```

O último comando confirma que Web e Android saem da mesma fonte. O prebuild baixa o modelo nativo do Expo. A versão esperada está em `TEMPLATE.lock.json`.

Depois dos testes do lote, criar `output/messaging39-candidate/release-gate.json` com `ready` e `imagesAvailable` iguais a `true` e `sourceFingerprint` igual ao `fingerprint` de `source-snapshot.json`. Então:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File apps/mobile/scripts/build-messaging39-android.ps1 -CandidateRoot $PWD -BuildUnsigned
```

O Gradle roda com `--offline`. Se faltar dependência no cache, rodar antes a mesma tarefa sem `--offline`.

## Assinar

Usar só a chave atual, sem a antiga e sem `--lineage`. Desde a 0.1.0, a publicação exige um certificado único em todas as versões do Android: `ops/connect-web/ConnectFinal.java`, na `main`, recusa um APK com linhagem. O certificado esperado está em `release-plan.PREPARED.json`.

Rodar `zipalign -P 16 -f 4` antes de assinar. Passar a senha por `--ks-pass file:` ou digitar quando pedido, nunca na linha de comando. O arquivo temporário da senha é apagado em seguida.

## Conferir

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File apps/mobile/scripts/inspect-messaging39-apk.ps1 -CandidateRoot $PWD -Apk APK_ASSINADO
```

O APK assinado precisa estar dentro do clone. Conferir também o SHA-256 do APK oficial anterior com `ops/connect-web/release.json`, na `main`, e o certificado dele com `apksigner verify --print-certs`. Depois, instalar por cima do APK oficial anterior num emulador, sem desinstalar, e repetir a entrada e a recuperação de senha.

## Exportar a Web e fechar o par

No mesmo clone, depois do `prepare-web.mjs`:

```powershell
npm --prefix apps/mobile run web:export
$W='output/connect-web-local'; $P='output/messaging39-candidate/web/public'
Copy-Item "$P/connect-public-config.json" $W
Copy-Item "$P/third-party" $W -Recurse
```

Com o APK assinado e conferido, num clone da `main` com a automação já ajustada para esta versão:

```powershell
$env:VERSION='0.1.5'; $env:BUILD='55'; $env:SOURCE_SHA='SHA_COMPLETO_DO_LOTE'
$env:CONNECT_BUILD_TOOLS="$env:ANDROID_HOME\build-tools\36.0.0"
python -B ops/connect-web/pack.py EXPORTACAO_WEB APK_ASSINADO NOTAS-0.1.5.md PASTA_NOVA
python -B ops/connect-web/release.py PASTA_NOVA
python -B ops/connect-web/test_release.py
```

`pack.py` monta o ZIP no formato que a publicação exige, recusa configuração pública diferente da que está no ar, confere o APK e só então grava `release.json`. Depois seguir `docs/delivery/CONNECT-WEB.md`, na `main`.

## O que foi ensaiado

Em 27/12/2026, no Linux, a sequência de preparação passou num clone limpo com Firebase e chave pública fictícios. Com chaves descartáveis e o APK de bancada, a assinatura com chave única passou no `ConnectFinal.java`, e a com linhagem foi recusada. A atualização por cima passou no emulador API 30. A exportação e a montagem do pacote Web também passaram. A leitura do APK anterior, a compilação no Windows, a chave definitiva e o Android 7 e 8 não foram testados.
