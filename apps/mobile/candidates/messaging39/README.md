# APK oficial da 0.1.x

Como gerar e assinar o APK oficial num computador Windows que tenha o arquivo do Firebase e a chave definitiva. Só no fechamento do lote e com autorização. Para testar sem esses arquivos, usar o [APK de bancada](../../../../tests/android-qa/README.md).

Nenhum caminho local, senha, chave, `google-services.json` ou `INPUT.json` entra no repositório.

## Preparar

Usar um clone limpo do commit do lote, dentro da pasta `output` de outro clone limpo. Os scripts recusam qualquer outro lugar. Clonar com `git -c core.autocrlf=false clone`, para os arquivos ficarem iguais aos do repositório. Precisa de Node 24, JDK 17 e SDK Android com `platforms;android-36`, `build-tools;36.0.0`, `ndk;27.1.12297006` e `cmake;3.30.5`.

1. Rodar `npm ci --ignore-scripts` em `apps/mobile` e em `packages/text`.
2. Criar no clone `output/messaging39-candidate/owner.json` com `purpose` igual a `messaging39-candidate-clone` e `mainCheckout` com o caminho do outro clone.
3. Criar `connect-public-config.INPUT.json` nesta pasta, com `schemaVersion` 1, `projectRef`, `projectUrl` e `publishableKey` do Supabase do Connect. Só a chave pública é aceita.
4. Apontar `CONNECT_ANDROID_FIREBASE_CLIENT` para o arquivo do Firebase, `ANDROID_HOME` para o SDK e `JAVA_HOME` para o JDK 17. O script confere o SHA-256 do arquivo com `release-plan.PREPARED.json`.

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
pwsh -File apps/mobile/scripts/build-messaging39-android.ps1 -CandidateRoot $PWD -BuildUnsigned
```

O Gradle roda com `--offline`. Se faltar dependência no cache, rodar antes a mesma tarefa sem `--offline`.

## Assinar

O certificado mudou na 0.1.0. Antes de assinar, olhar como o APK oficial anterior foi assinado, porque o novo precisa seguir o mesmo formato:

```powershell
apksigner verify --verbose --print-certs APK_ANTERIOR
apksigner lineage --in APK_ANTERIOR --print-certs
```

| O APK anterior mostra | Como assinar |
|---|---|
| Linhagem com a chave antiga e a atual | Chave antiga, `--next-signer` com a atual, `--lineage` e `--rotation-min-sdk-version 28` |
| Só a chave atual, sem linhagem | Só a chave atual |

Com linhagem, a chave antiga também é necessária: sem ela o `apksigner` recusa, porque o Android 7 e 8 só reconhece o primeiro certificado. Sem `--rotation-min-sdk-version 28`, o padrão usa a chave antiga até o Android 12 e o `inspect-messaging39-apk.ps1` recusa o resultado.

Rodar `zipalign -P 16 -f 4` antes de assinar. Passar a senha por `--ks-pass file:` ou digitar quando pedido, nunca na linha de comando. O arquivo temporário da senha é apagado em seguida.

## Conferir

```powershell
pwsh -File apps/mobile/scripts/inspect-messaging39-apk.ps1 -CandidateRoot $PWD -Apk APK_ASSINADO
```

O APK assinado precisa estar dentro do clone. Depois, instalar por cima do APK oficial anterior num emulador, sem desinstalar, e repetir a entrada e a recuperação de senha.

## O que foi ensaiado

Em 27/12/2026, no Linux, a sequência de preparação passou num clone limpo com Firebase e chave pública fictícios. Com chaves descartáveis e o APK de bancada, passaram os dois modos de assinatura, a recusa sem a chave antiga e a atualização por cima no emulador API 30. A leitura do APK anterior, a compilação no Windows, a chave definitiva e o Android 7 e 8 não foram testados.
