# APK de bancada no emulador Android

`ui.mjs` conduz a tela pelo `adb` e leva as chamadas do app aos servidores locais. `prepare-bench.mjs` prepara, numa cópia descartável, um APK que fala com `http://10.0.2.2:56333`. As mudanças que ele faz **nunca** podem entrar no produto: configuração pública e Firebase fictícios, `fetch` do Supabase desviado e HTTP sem TLS. Os ensaios são [cadastro, CPF e senha](../unique-cpf-qa/README.md) e [recuperação de senha](../password-reset-qa/README.md).

Os roteiros apagam os dados do app `com.resicheck.connect.pendingonlinephone` no aparelho conectado. Usar só em emulador descartável.

## Montar e instalar

Precisa de JDK 17 e do SDK Android com `platforms;android-36`, `build-tools;36.0.0`, `ndk;27.1.12297006` e `cmake;3.30.5`.

```sh
git clone . /tmp/bancada && cd /tmp/bancada
npm ci --prefix apps/mobile && npm ci --prefix packages/text
C=apps/mobile/candidates/messaging39
export CONNECT_ANDROID_FIREBASE_CLIENT=$PWD/output/messaging39-candidate/bench-firebase.json
node CHECKOUT/tests/android-qa/prepare-bench.mjs $PWD source
node $C/prepare-android.mjs --root $PWD --prepare-only
npm --prefix apps/mobile run prebuild:android
node $C/prepare-android.mjs --root $PWD --apply-native
node CHECKOUT/tests/android-qa/prepare-bench.mjs $PWD native
cd apps/mobile/android
NODE_ENV=production ./gradlew :app:assembleRelease --init-script messaging39-android.init.gradle -PreactNativeArchitectures=x86_64 -Pandroid.cmakeVersion=3.30.5 --no-daemon
```

Assinar com uma chave descartável (`zipalign` e `apksigner`) e instalar com `adb install --no-incremental`. Se o Maven Central responder 429, usar o espelho `https://maven-central.storage-download.googleapis.com/maven2/` num init script.

`CONNECT_QA_ADB` aponta para o `adb`. `CONNECT_QA_SLOW=2` dobra as esperas em emulador sem aceleração. Sem `/dev/kvm`, a imagem API 30 `aosp_atd` x86_64 funciona com `ANDROID_I_WANT_MY_TCG=yes` e `-accel off`.

O app bloqueia captura de tela. A conferência usa `uiautomator dump`.

Não prova aparelho físico, APK oficial assinado, TLS, uso com o teclado aberto, leitor de tela, preenchimento automático nem entrega real de e-mail.
