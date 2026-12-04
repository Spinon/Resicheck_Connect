# APP-028 / APP-051 — apresentação Android de um aviso genérico

Candidato local para o pré-alfa. O teste usa o apresentador de Android em `apps/mobile/native/notifications`. O APK de QA tem outro applicationId e não declara INTERNET. O receiver de injeção existe exclusivamente no manifesto do ensaio, protegido por android.permission.DUMP. As fontes de entrega da 0.0.40 não incluem esse receiver.

## Prova em emulador API 36, 04/12/2026

- Antes de conceder POST_NOTIFICATIONS, o evento sintético recebeu resultado 0. A permissão foi concedida pelo botão do aplicativo e pelo diálogo normal do Android.
- Com o launcher em primeiro plano, um evento local recebeu resultado 1. O painel de notificações mostrou “ResiCheck Connect”, sem remetente, empresa, conversa ou mensagem. Tocar no aviso abriu a atividade inicial da instalação.
- Com bloqueio do dispositivo efetivamente ativo e tela apagada (keyguard showing=true, mWakefulness=Asleep), a lista começou sem aviso da QA. Um novo evento gerou uma notificação no canal de mensagens. A repetição do mesmo evento manteve a contagem. O dispositivo continuou bloqueado e adormecido. O app não foi aberto para gerar o aviso. O teste verificou o registro no Android enquanto bloqueado; a aparência final depende da preferência de tela bloqueada do sistema.
- O ensaio exercitou o NotificationManager e a proteção da permissão em APK local. O transporte foi uma injeção sintética dirigida à QA. O fluxo de abrir/recarregar o chat não participou. Nenhuma mensagem passou por FCM.

## Reproduzir a parte nativa

Com Python, JDK 17, Android SDK 36 e build-tools 36.0.0, execute no repositório:

```text
python tools/android/notification-qa/build.py --sdk <android-sdk> --jdk <jdk-17> --out <diretorio-privado>/notification-qa.apk
adb -s <emulador-descartavel> install <diretorio-privado>/notification-qa.apk
adb -s <emulador-descartavel> shell am start -W -n com.resicheck.connect.qa.notification/.QaHome
adb -s <emulador-descartavel> shell am broadcast -a com.resicheck.connect.qa.MESSAGE -n com.resicheck.connect.qa.notification/.QaDelivery
```

O build usa uma chave de depuração descartável. Depois de autorizar pelo formulário do Android, repetir o evento em segundo plano e, separadamente, com o aparelho bloqueado. Verificar o pacote e o canal no registro de notificações, sem despejar conteúdo do aparelho pessoal.

## O que falta para uma entrega remota

Na revisão 0.0.40 examinada, não há configuração FCM para o applicationId, dependência de recepção, associação do token à instalação/sessão ou remetente de chat. A presença do Google Play Services no emulador não configura o projeto. A próxima integração deve vincular o token de instalação ao usuário autenticado, invalidá-lo em troca de conta e revalidar destinatário, empresa, vínculo, preferências e importância antes de cada envio. Para o mesmo usuário cliente/funcionário da empresa, o próprio atendimento deve ser excluído da seleção de destinatários. O aceite remoto requer um evento genuíno entre duas contas sintéticas chegando com o app em segundo plano e com o dispositivo bloqueado, sem abrir o chat para induzir o resultado. Abrir a notificação deve reautorizar o destino. Níveis de privacidade mais detalhados continuam sujeitos à escolha explícita do usuário. O apresentador deste recorte admite apenas o nível mínimo.

Referências: [recepção oficial no Android](https://firebase.google.com/docs/cloud-messaging/android/receive-messages) e [permissão do sistema](https://developer.android.com/develop/ui/views/notifications/notification-permission).

A política compartilhada local agora recusa leitura, escrita, Realtime, download e aviso para o próprio atendimento quando há vínculo ativo de funcionário na mesma empresa. Os 33 testes de acesso e notificação passaram com controle positivo de outro funcionário e do cliente em outra empresa. A cobertura é da implementação local em TypeScript. A proteção equivalente nas rotas SQL e no cliente distribuído ainda precisa de validação.
