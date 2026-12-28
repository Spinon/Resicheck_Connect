# APP-024 · Recuperação de senha

A pessoa informa o e-mail, recebe um código e o digita com a nova senha no próprio Connect. Não há link no e-mail. Assim o Android não depende de App Link e um verificador de e-mail não consome o pedido.

O Auth decide tudo: validade e uso único do código, força da senha, encerramento das outras sessões e exigência do segundo fator. O cliente não ativa sessão com o código. Depois da troca, a pessoa entra normalmente.

## Antes de publicar um cliente com esta tela

Os passos 1 a 3 foram feitos em 27/12/2026, com autorização de Lucas: modelo trocado, remetente próprio conferido, código de 8 números com validade de 1 hora. O passo 4 está pendente.

1. Em Authentication → Email Templates → Reset Password, usar `../../templates/recovery.html` e o assunto que está em `../../config.toml`. O modelo padrão traz um link e não mostra o código, então a tela não funcionaria. Guardar o modelo atual para reverter.
2. Conferir em Authentication → SMTP Settings se há um remetente próprio. Em 27/12/2026, a [documentação do Supabase](https://supabase.com/docs/guides/auth/auth-smtp) diz que o remetente embutido só entrega para membros da equipe do projeto, com 2 mensagens por hora. Projetos gratuitos criados desde 03/06/2026 também [não editam o modelo](https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier) sem remetente próprio.
3. Conferir validade do código (até 1 hora), limites de verificação e tamanho. O cliente aceita de 6 a 10 números. Oito dificultam tentativas por adivinhação.
4. Pedir um código com conta de teste não reservada, trocar a senha e entrar. Depois repetir no APK candidato.

Para reverter, restaurar o modelo anterior. O cliente 0.1.4 e os anteriores não usam este e-mail.

## Limites conhecidos

- O app mostra a mesma resposta para qualquer e-mail. Quem chama a API do Auth diretamente ainda pode perceber diferenças do próprio GoTrue: um segundo pedido em seguida devolve 429 só para conta existente, e o envio pode mudar o tempo de resposta. Fechar isso exige uma camada no servidor, como CAPTCHA ou uma função intermediária.
- Conta com autenticador ativo não troca a senha só com o e-mail. O servidor recusa e a tela orienta a falar com a equipe.
- Reenvio da confirmação de cadastro continua fora deste recorte.
