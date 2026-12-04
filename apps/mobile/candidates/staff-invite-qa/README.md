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

## Diagnóstico público de 04/12/2026

Às 16:11:02 UTC, um GET HTTPS anônimo a `/.well-known/assetlinks.json`, com TLS validado e sem seguir redirecionamentos, retornou HTTP 404, `Content-Type: text/html`, sem `Location`. O corpo de 2.970 bytes era HTML. Nesse instante o Android não tinha uma declaração pública para comparar com o certificado. O código 1024 observado no AVD, isoladamente, não identifica a causa.

A cópia Phone 0.0.40/build 40, pacote `com.resicheck.connect.pendingonlinephone`, teve SHA-256 `74401bdf2426334f294fd10ac5a1c0533b95184e9a54c60f0dd3bdb5b479c878`, igual ao recibo de assinatura. O SDK verificou as assinaturas v2 e v3 e um único certificado `CN=Android Debug`, SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`. O manifesto compilado dessa cópia não declara BROWSABLE, autoVerify nem o caminho do convite. O filtro e o aceite explícito foram exercitados na variante local de QA de d9ff0b50c922. O toque normal com domínio verificado continua pendente.

### Preparação para uma rodada autorizada

1. Conferir o **APK que será distribuído** com `apksigner verify --verbose --print-certs` e `aapt dump xmltree APK AndroidManifest.xml`. Validar o pacote, o filtro restrito a HTTPS no host e caminho de funcionário já testados, e a impressão de distribuição aprovada. Se houver assinatura gerenciada pela loja, conferir o certificado do APK entregue pela loja. A assinatura de teste do pré-alfa não é elegível para este domínio. Para atualização sobre a 0.0.40, verificar a compatibilidade do instalador antes de escolher o plano de distribuição.
2. [Modelo de uma entrada](assetlinks.statement.example.json). O marcador deve ser substituído pela impressão pública aprovada, em 32 pares hexadecimais separados por dois-pontos. O modelo é um único objeto para revisão. O documento servido deve ser um array. A rota de convite é delimitada no manifesto; verificar o restante dos filtros do APK final.
3. Imediatamente antes de eventual alteração, obter o estado vigente pelo canal de gestão autorizado e pelo GET público. Guardar os bytes e o hash de qualquer documento existente, e conferir a configuração que atende o caminho. Se houver array válido, preservar cada declaração e eventual regra dinâmica; incluir apenas a declaração acordada se faltar. Parar para revisão caso exista uma declaração conflitante, um documento inválido ou mudança desde a leitura. Um 404 público, sozinho, não prova ausência de arquivo na hospedagem.
4. Após uma futura ativação, exigir GET direto HTTP 200 com `application/json`, array válido, entradas anteriores preservadas e par pacote/certificado correto. Em instalação de teste com o APK assinado, conferir `adb shell pm get-app-links PACOTE` e estado `verified`. Tocar o link sintético normalmente, sem fixar aplicativo, conferir a empresa antes de aceitar e não registrar o fragmento.
5. Para reverter, comparar antes o estado vigente com o hash instalado. Restaurar o documento anterior byte a byte se continuar igual; se o operador comprovou que o arquivo foi criado nesta rodada, retirar somente esse arquivo. Se houve alteração concorrente, conciliar apenas a entrada acrescentada e preservar as demais. Repetir o GET para conferir o estado inicial e considerar a reverificação pelo Android nos dispositivos.

[Formato oficial do Digital Asset Links](https://developer.android.com/training/app-links/configure-assetlinks)

## Atualização das instalações 0.0.40 · decisão para APP-163

Leitura do APK Phone com `aapt dump badging` e `apksigner verify --print-certs`: `minSdkVersion=24` (Android 7.0), pacote `com.resicheck.connect.pendingonlinephone`, certificado público Android Debug com a impressão registrada acima. Nenhuma operação de assinatura foi executada. A recomendação imediata é manter a instalação 40, o convite via navegador e a QA em pacote separado. A conferência e o aceite explícito Web passaram no Chromium com banco descartável; a disponibilidade de cada rota na Web hospedada não foi retestada neste estudo.

Para atualizar no lugar, manter o mesmo application ID, usar um versionCode superior a 40 para o próximo lote e comprovar continuidade de assinatura perante o Android. A rotação requer uma linhagem válida autorizada pelo assinador anterior para o novo, com capacidade de herdar os dados instalados. A impressão pública sozinha não cria essa prova. A disponibilidade de uma linhagem existente ou dos assinadores sob custódia autorizada permanece sem verificação. [Regras de atualização](https://developer.android.com/google/play/app-updates) · [apksigner](https://developer.android.com/tools/apksigner)

| Android da instalação 40 | Efeito para a atualização direta do APK |
|---|---|
| API 24–27 | Esses aparelhos ignoram a prova v3. Para atualizar no lugar, precisam reconhecer a assinatura original no bloco compatível (v2). Se a distribuição abandonar totalmente o assinador anterior, manter a 40 com alternativa Web ou planejar reinstalação. |
| API 28–32 | A rotação v3 permite reconhecer a nova assinatura com linhagem válida ao escolher explicitamente o limiar 28. Com o limiar padrão 33, esses aparelhos continuam vendo o assinador anterior. Avaliar o limiar 28 em aparelhos representativos antes de adotá-lo. |
| API 33+ | A rotação padrão v3.1 usa o novo assinador com a linhagem. É a primeira faixa recomendada para ensaiar a atualização no lugar. |

[Rotação v3](https://source.android.com/docs/security/features/apksigning/v3) · [Rotação por versão com v3.1](https://source.android.com/docs/security/features/apksigning/v3-1)

Uma atualização aceita conserva o espaço privado do app. Antes de prometer continuidade, ensaiar com a 40 instalada e dados sintéticos nas faixas relevantes: confirmar mesmo UID, restauração de sessão válida, rascunho e acesso ao cache após revalidar a conversa. Uma sessão expirada ainda exige autenticação. Uma assinatura independente, sem linhagem aceita pelo aparelho, impede a atualização sobre a 40. Desinstalar para instalar no mesmo pacote remove os dados locais do app; planejar novo login/MFA quando aplicável, cache a reconstruir e perda de rascunhos ou envios ainda apenas locais. O histórico já confirmado no servidor volta conforme o acesso da conta. [Armazenamento específico do app](https://developer.android.com/training/data-storage/app-specific)

O pacote de QA `com.resicheck.connect.qa.app271local` pode coexistir com a 40, com sessão e cache próprios. O convite Web permite continuar pela conta autenticada do navegador. Ambas as alternativas preservam a instalação atual. Para o toque automático, adiar a associação do domínio até haver APK com filtro e certificado de distribuição aprovado; a assinatura de debug fica fora da declaração pública.
