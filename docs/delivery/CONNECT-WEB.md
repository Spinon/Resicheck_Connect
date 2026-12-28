# Publicação manual do ResiCheck Connect

## Estado

Ativo somente por disparo manual. O [pré-voo com FTPS](https://github.com/Spinon/Resicheck_Connect/actions/runs/49027374497) da 0.0.42 conferiu índice, configuração, pacote privado, diretório e troca com retorno de arquivos temporários. O modo `validar` continua sem acesso à hospedagem. `conferir` usa a pasta exclusiva e não substitui o índice. `publicar` e `reverter` exigem o par aprovado e conferido.

## Conferência de cada lote

1. Seguir [ENTREGAS.md](ENTREGAS.md). Fixar versão, build, SHA completo da fonte examinada e hashes reais de Web, APK assinado, notas e índice anterior em [release.json](../../ops/connect-web/release.json). Conferir origem em clone limpo. O SHA da fonte pode diferir do commit que atualiza a automação em main. Não misturar os históricos. Usar nomes de pacote conforme `release.py` e revisar qualquer mudança de estrutura.
2. Na raiz do checkout da automação, definir `VERSION` e `SOURCE_SHA` e rodar `python -B ops/connect-web/release.py PASTA_DOS_ARTEFATOS`. A pasta privada deve conter ZIP, APK Phone e `NOTAS-<versão>.md`. Não versionar esses binários. `ops/connect-web/pack.py` monta essa pasta e grava `release.json` a partir da exportação Web, do APK assinado e das notas. Confirmar o certificado anterior, instalação, login, conversa e mídia no Android, Web em navegador e acesso ao destino de distribuição do APK antes do corte.
3. Em [Actions do Connect](https://github.com/Spinon/Resicheck_Connect/actions/workflows/connect-web.yml) escolher **Run workflow**, branch **main**, versão e SHA da fonte, modo **validar**. Também é possível executar `gh workflow run connect-web.yml --repo Spinon/Resicheck_Connect --ref main -f mode=validar -f version="$VERSION" -f commit="$SOURCE_SHA"`. Conferir a execução e o commit da automação. Não há gatilho por push ou tag. Não executar código de uma ref informada pelo operador.
4. Só prosseguir com publicação autorizada e as duas pontas preparadas. Guardar juntos em privado o registro técnico, a cópia de retorno e as notas. Ao usuário encaminhar apenas o aviso e os links de entrega.

## Preparação protegida

- Usar somente a conta adicional de [FTP da Hostinger](https://www.hostinger.com/support/1583246-how-to-create-additional-ftp-accounts-in-hostinger/) atribuída a `domains/resicheck.com.br/public_html/connect/` pelo painel do Connect. Não usar a conta principal, a raiz do domínio ou a VPS. Se houver troca de servidor, parar para reconferir o endereço e o nome TLS. O alias FTP precisa resolver para o IP do plano. A conexão explícita na porta 21 valida a cadeia e o nome do servidor da Hostinger em controle e dados. Nunca desligar a validação de certificado.
- O ambiente `connect-web` é exclusivo da branch `main`. Os segredos `CONNECT_FTPS_USER` e `CONNECT_FTPS_PASSWORD` ficam somente ali. Conferir a restrição antes de cada lote. Não colocar credenciais em argumentos, arquivos, repositório, logs ou chat.
- Para preservar `contents: read`, o fluxo usa o ZIP aprovado diretamente no ambiente, sem depender de acesso a rascunhos de releases ou publicar binários no repositório. Com as variáveis do passo 2, executar `python -B ops/connect-web/stage.py PASTA_DOS_ARTEFATOS` para testar a recomposição e então repetir com `--prepare` para guardar 12 partes protegidas via entrada padrão do GitHub CLI. Usar só com o fluxo parado e guardar a cópia privada anterior. Se faltar parte, o hash impede conexão. O limite atual é 414.000 bytes. Acima dele, revisar o transporte. Manter o pacote do último lote para reversão.
- Em `main`, executar novamente o comando do passo 3 com `mode=conferir` e adicionar `-f apk_sha256=HASH_DO_APK`. O workflow verifica os hashes antes de autenticar, confere a raiz virtual e os diretórios via MLSD, lê a configuração e o índice também por HTTPS, ensaia troca e volta apenas em nomes temporários e confere a limpeza. Exigir sucesso do job de hospedagem e mesma revisão da automação antes da promoção. Se a execução foi interrompida, conferir os dois destinos antes de prosseguir.

## Corte supervisionado após ativação

- Conferir novamente o SHA do APK privado no destino de preparação e o ZIP. No mesmo workflow selecionar `publicar` com o SHA-256 do APK conferido. O operador coordena o Drive e o Git. O workflow trata apenas da Web. Não há transação única entre esses sistemas.
- Guardar o índice atual e os ativos da versão anterior. A operação exige configuração e índice de base idênticos no host e em HTTPS. Envia somente CSS e JS de nomes imutáveis, verifica os bytes públicos e troca o índice por último. Não sobrescrever configuração, imagens comuns ou outros serviços. Se houver diferença de versão ou falha, não repetir às cegas.
- Verificar https://connect.resicheck.com.br/ pelo login, banner de versão/build e arquivos de mesmo hash. Confirmar o APK correspondente e as notas no canal habitual, com o acesso previsto e sem mudar permissões. Conferir o SHA da branch de entrega no remoto. Registrar o resultado real.
- Se a troca do índice falhar, a rotina tenta restaurá-lo apenas se a versão nova foi reconhecida. Se o outro destino falhar após a troca, suspender a divulgação, conferir o estado e usar `reverter` com o mesmo manifesto e dados. O índice de retorno precisa corresponder a `previous_index`. Conferir novamente a Web e a disponibilidade do APK anterior. Se houver divergência ou perda de canal, preservar as duas versões e reconciliar pelo acesso autorizado antes de nova tentativa.

<a id="canais-e-instalacao-limpa"></a>
## Canais e instalação limpa

O ambiente de teste usa banco próprio e compartilhamento privado. Não misturar credenciais, vínculos ou mensagens com o ambiente oficial. Identificar a homologação no nome e na interface dos próximos pacotes internos. O 47 permanece com cadastro fechado. Antes de receber novos testadores, comprovar a entrada pelo link privado no celular de uma pessoa autorizada de fora da equipe Supabase, incluindo entrega e retorno HTTPS quando aplicáveis e isolamento dos dados. Essa prova é do canal privado futuro.

Para o par oficial 0.1.0, usar build 50. A assinatura definitiva exige instalação limpa para quem vem da versão pública 0.0.43. Antes de remover o app, finalizar envios, conferir acesso ao e-mail e à senha e salvar o que só existe no aparelho. Login, rascunhos e cópias locais se perdem. Conta e conversas sincronizadas no mesmo ambiente oficial continuam no servidor. Não publicar o intermediário.

Executar a validação local do manifesto com CONNECT_BUILD_TOOLS apontando para as ferramentas do SDK. ConnectFinal.java verifica o certificado definitivo único em cada API 24 a 36. O verificador de linhagem continua reservado às pontes. O arquivo de associação existente deve coincidir byte por byte e permanecer no rollback.

Conferir a cópia privada do .htaccess exclusivo de public_html/connect/ no hPanel. Ensaiar em Apache isolado com APACHE_BIN, APACHE_MODULES e CONNECT_RELEASE_50 apontando para a pasta privada com o ZIP e htaccess-original.private. Rodar python3 -B ops/connect-web/test_50_fixture.py -v e exigir sucesso sem salto. O ensaio confere o hash da base, acrescenta somente invite-routes.htaccess e testa as duas rotas por HTTPS antes e após a reversão. Nenhuma alteração no servidor pelo teste.

Quando os testes principais estiverem aprovados, incorporar somente o fragmento revisado na pasta exclusiva, conferindo a base imediatamente antes. Exigir os dois GETs com índice idêntico, sem redirecionamento e com no-store. Se o par falhar, primeiro reverter o índice pelo workflow e depois restaurar somente o .htaccess cuja soma ainda corresponda à edição desta entrega. Abortar diante de edição concorrente. Preservar o JSON em .well-known.

### Rotas na entrega 0.1.0, build 50

Usar o mesmo workflow protegido e par conferido. Com o índice 43 ainda instalado, o modo manual **rotas** incorpora somente o bloco testado em Apache ao arquivo exato revisado. Valida os dois hashes, troca por rename no mesmo diretório e confere o índice, a associação Android e a configuração em HTTPS. Em divergência das sondas, restaura o arquivo anterior se ainda for o que acabou de instalar. Exigir o modo **conferir** depois. Para retorno, conferir primeiro o índice 43 (usar **reverter** se a versão 50 foi promovida) e então **desfazer-rotas**. Esse modo só remove o sufixo se ambos os hashes conferirem. Não executar em caso de outra revisão. O pacote Web continua com oito arquivos.
