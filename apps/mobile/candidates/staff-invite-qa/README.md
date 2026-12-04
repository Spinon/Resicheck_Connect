# APP-163 · convite de funcionário no Android de QA

A variante local `staffInviteQa` usa a PrivacyActivity do pacote de QA
`com.resicheck.connect.qa.app271local`. O manifesto acrescenta um único filtro
VIEW/DEFAULT/BROWSABLE com autoVerify para HTTPS, host `connect.resicheck.com.br`
e prefixo `/v1/membership-invites/staff/`. O codec e a sessão continuam
responsáveis por validar o convite e a tela pede confirmação antes do aceite.
A aplicação e as demais atividades herdam a configuração do shell.

O init script é opt-in. Em uma montagem de QA com a entrada normal do candidato,
a variante usa a entrada JS configurada pelo projeto (convites em
`candidate-secret-v1`). Para o ensaio offline abaixo, a propriedade
`connectOfflineInviteFixture=true` seleciona um bundle Hermes local apenas
nessa variante. O shell de QA precisa usar o application ID e o namespace acima.

No checkout, em PowerShell:

```powershell
node supabase/candidates/staff-multi-company/open-chat/bundle.android.cjs --staff-invite
New-Item -Force -ItemType Directory output/staff-invite-native/assets | Out-Null
& apps/mobile/node_modules/hermes-compiler/hermesc/win64-bin/hermesc.exe -emit-binary -out output/staff-invite-native/assets/index.android.bundle output/staff-invite-native/index.android.js
$init = (Resolve-Path apps/mobile/candidates/staff-invite-qa/staff-invite-qa.init.gradle).Path
```

Na raiz Gradle do shell de QA, na mesma sessão:

```powershell
.\gradlew.bat --offline -I $init :app:assembleStaffInviteQa -PconnectOfflineInviteFixture=true -PreactNativeArchitectures=x86_64
```

Instalar a variante no AVD descartável Connect_Demo_API36 e abrir pelo ícone.
Da raiz do checkout, executar
`python supabase/candidates/staff-multi-company/invite/android/verify-ui.py`.
O botão da fixture emite o evento de URL dentro do processo do app. A tela,
o codec, o binding de Linking e a proteção de primeiro plano são do Connect.
Sessão, empresa e resposta de aceite são locais e sintéticas. O valor da fixture
não sai do processo; o driver só toca controles e verifica rótulos.

Para conferir o resolvedor do sistema, usar `pm get-app-links` para o pacote e
`cmd package query-activities` / `resolve-activity` com VIEW/BROWSABLE
e o caminho sintético sem fragmento. A prova de toque verificado exige o estado
`verified` para o domínio e resolução normal para o Connect. A escolha manual
de aplicativo e o evento interno não comprovam essa associação.

[Verificação oficial do Android](https://developer.android.com/training/app-links/verify-applinks)
