// Drives a QA APK in an emulator against the disposable Auth. The APK must be
// built only for this bench: its fetch points to http://10.0.2.2:56333.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {app,launch,openGate,openRecovery,press,sh,text,type} from '../android-qa/ui.mjs';
import {AUTH,startStack} from './stack.mjs';

const qa=await startStack(),gate=await openGate({auth:AUTH}),{requests}=gate;
try{
  const person=await qa.account(),password='Nova'+randomBytes(8).toString('hex');
  await sh('pm','clear',app);await launch();
  await openRecovery();await type('E-mail',person.email);await press('Enviar código');
  await text('Se houver uma conta com este e-mail');console.log('ok receipt');
  const code=await qa.code(person.email);
  await sh('input','keyevent','KEYCODE_HOME');await delay(5000);await launch();
  await text('Se houver uma conta com este e-mail');console.log('ok left for the e-mail and came back');
  await type('Código recebido por e-mail',code==='000000'?'000001':'000000');await type('Nova senha',password);await press('Salvar nova senha');
  await text('Código incorreto ou vencido');console.log('ok wrong code');
  await sh('am','force-stop',app);await launch();
  await openRecovery();await type('E-mail',person.email);await press('Já tenho um código');
  await type('Código recebido por e-mail',code);await type('Nova senha','abc');await press('Salvar nova senha');
  await text('Código confirmado.');console.log('ok restart, then code accepted and weak password refused');
  await type('Nova senha',password);await press('Salvar nova senha');
  await text('Senha alterada.');await press('Ir para entrar');console.log('ok changed');
  await type('E-mail',person.email);await type('Senha',person.password);await press('Entrar');
  await text('E-mail ou senha inválidos.');console.log('ok old password refused');
  await type('E-mail',person.email);await type('Senha',password);await press('Entrar');
  await text('Andamento do cadastro');console.log('ok signed in with the new password');
  assert(requests.includes('PUT /auth/v1/user 200'));
  console.log('Android password reset passed');
}finally{console.log(requests.join('\n'));await qa.stop();gate.close();}
