# Notificações no APK interno de QA

A composição de loopback usa o Android Keystore do app para a credencial de renovação. A interface e o serviço usam o mesmo `QaSessionOwner` no processo padrão. O módulo React conserva as operações de aquisição, gravação condicional e limpeza do cofre. A composição usual do app continua usando sua implementação padrão. O material de autenticação permanece fora de evidências e do repositório.

## Inicialização e autorização

- No processo frio, o receptor admite somente o formato esperado do evento. O gerenciador pode renovar a sessão pelo gateway de QA, confere o usuário da resposta e a validade do token e grava a rotação no cofre. O token de acesso permanece em memória.
- Quando a UI começa a assumir a sessão, o gerenciador invalida imediatamente a decisão de exibição pendente. Se já existe uma renovação fria em trânsito, a UI recebe o registro depois da conclusão dessa rotação. Dali em diante, o receptor usa o token vinculado pela UI. Uma corrida com logout ou troca de conta pode suprimir o aviso.
- A RPC `can_display_connect_android_push` decide para cada evento se o destinatário ainda pode recebê-lo. Antes da apresentação, o gerenciador confere novamente a validade e a identidade do token atual. O aviso genérico usa o apresentador existente. Uma resposta recusada, incerta ou tardia encerra a tentativa.
- A limpeza da UI usa a mesma geração do cofre. Uma gravação atrasada, de uma geração encerrada por logout, é recusada. O controle de versão do cofre continua sendo aplicado pelo armazenamento original.

## Preparar a composição interna existente

1. Usar somente o projeto Android descartável já montado com SDK Firebase Messaging para o pacote de QA, `ConnectNotificationPresenter`, serviço `QaConnectMessagingService` não exportado e gateway de loopback. A configuração pública do cliente e o remetente externo têm custódias separadas.
2. Na raiz do repositório, executar `python tools/android/notification-qa/fcm/prepare-session.py <raiz-android-qa>`. O script confere o pacote e a referência sintética da fixture e instala o par de módulos que compartilha o gerenciador. Usar o transporte `bindQaPushToTransport(transport, exactOrigin)` da entrada interna existente.
3. O gateway privado precisa oferecer a renovação de sessão, as RPCs de registro e confirmação de instalação e a decisão de exibição. O registro e o recebimento são definidos em `supabase/candidates/android-push/{registration,destinations,receive}.sql`. Para envio contínuo, consultar `RECURRING.md` no mesmo diretório.

## Ensaio no emulador com processo encerrado

Usar o AVD descartável `Connect_FCM_Disposable_041` em modo read-only, com Wi-Fi e dados móveis desligados e o pacote de ensaio livre. O servidor de teste escuta apenas em loopback e recebe tráfego via ADB. O estímulo simula a mensagem de dados após a entrada FCM. A ponte React da UI grava uma sessão sintética no cofre nativo. A renovação e a decisão remota são simuladas. O encerramento do processo, a descriptografia, a rotação, o logout e o aviso do sistema usam o Android real do emulador.

Na raiz Gradle preparada, executar `gradlew --offline :app:assembleRelease -PreactNativeArchitectures=x86_64 -I <kit>/process-test/probe.init.gradle -PcoldProbeKit=<kit>/process-test`, em que `<kit>` é o caminho absoluto deste diretório. O script exclusivo do ensaio atribui o sufixo `.coldprobe`, marca o APK como `testOnly`, remove a inicialização automática do Firebase e exige a permissão de sistema DUMP no receptor de teste. Instalar com `adb -s <serial> install -t <apk>` e executar `python <kit>/process-test/run.py --serial <serial>`.

O teste exige ausência de PID e `stopped=false` após `am kill`, seguido de um PID novo, tela apagada e um aviso com o ID esperado antes de reabrir a UI. Confere recusa de exibição, expiração, falha de renovação e logout em trânsito. O controle **Forçar parada** verifica `stopped=true` e não reativa o pacote. Ao terminar, desinstalar a variante de teste e encerrar o AVD. A montagem de QA sem o script de ensaio deve conter o serviço normal e zero ocorrências de `com.resicheck.connect.notifications.Probe` no manifesto ou nas classes DEX.

Os testes de contrato do provedor permanecem em `cold-session.test.mjs`. A RPC com sessão revogada ou vencida possui cobertura em PostgreSQL descartável. A entrega pelo FCM após morte do processo em aparelho físico continua pendente.
