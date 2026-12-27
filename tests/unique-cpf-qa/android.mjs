// The bench APK in an emulator against the disposable Auth, database and API:
// signup, confirmation e-mail, CPF, repeated CPF and password reset on the same
// installation. See README.md. Emulator proof only, not a physical phone.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {app,launch,nodes,openGate,openRecovery,press,sh,shown,text,type,until} from '../android-qa/ui.mjs';
import {startStack,syntheticCpf} from './stack.mjs';

const qa=await startStack({mail:true}),gate=await openGate({auth:qa.authURL,rest:qa.restURL}),{requests}=gate;
const accounts=email=>Number(qa.query(`select count(*) from public.profiles p join auth.users u using (id) where u.email='${email}'`,'supabase_admin'));
const calls=()=>requests.filter(r=>r.includes('/rpc/register_profile')).length;
const secret=()=>'Nova'+randomBytes(8).toString('hex');
async function signIn(email,password){await type('E-mail',email);await type('Senha',password);await press('Entrar');}
async function profile(name,cpf){await type('Nome',name);await type('CPF',cpf);await press('Criar minha conta');}
// The bench has no company tables, so the companies page can only offer a retry.
async function opened(email){await text('Escolha uma empresa para ver seus acessos.');assert.equal(accounts(email),1);}
async function signOut(){
  await press('Conta');await text('O que mudou');
  for(let i=0;i<2;i++)await sh('input','swipe','540','1700','540','300','400');
  await press('Sair da conta');await until('sign-in page',n=>n.label==='Esqueci minha senha');
}
try{
  const cpf=syntheticCpf(),mask=cpf.replace(/(...)(...)(...)(..)/,'$1.$2.$3-$4');
  const email='nova-'+randomBytes(6).toString('hex')+'@example.test',password=secret(),changed=secret(),second=await qa.person();
  await sh('pm','clear',app);await launch();
  await press('Criar uma conta');await text('Já tenho conta');await type('E-mail',email);await type('Senha',password);await press('Criar conta');
  await text('Solicitação recebida.');await qa.confirmSignup(email);console.log('ok signup and confirmation e-mail');
  await press('Ir para entrar');await signIn(email,password);await text('Cada CPF pode ter uma conta');
  await type('Nome','Ana Teste');await press('Criar minha conta');await until('CPF error',n=>/CPF/.test(n.text)&&/Informe|Confira/.test(n.text)&&!/uma conta/.test(n.text));
  await type('CPF',cpf.slice(0,10)+(Number(cpf[10])+1)%10);await press('Criar minha conta');await text('Confira os dígitos verificadores do CPF.');
  assert.equal(calls(),0);console.log('ok missing and invalid CPF stay on the phone');
  await type('CPF',cpf);assert([cpf,mask].includes(await shown('CPF')));await press('Criar minha conta');await opened(email);console.log('ok account open with CPF');
  await signOut();await signIn(second.email,second.password);await text('Cada CPF pode ter uma conta');
  await profile('Outra Pessoa',cpf);await text('Não foi possível criar a conta com estes dados.');
  assert.equal(accounts(second.email),0);console.log('ok repeated CPF refused');
  await profile('Outra Pessoa',syntheticCpf());await opened(second.email);console.log('ok same person continues with another CPF');
  await signOut();await openRecovery();await type('E-mail',email);await press('Enviar código');await text('Se houver uma conta com este e-mail');
  await type('Código recebido por e-mail',await qa.resetCode(email));await type('Nova senha',changed);await press('Salvar nova senha');
  await text('Senha alterada.');await press('Ir para entrar');console.log('ok password changed with an 8-digit code');
  await signIn(email,password);await text('E-mail ou senha inválidos.');console.log('ok old password refused');
  await signIn(email,changed);await opened(email);assert.equal(accounts(email),1);console.log('ok signed in with the new password, same account');
  console.log('Android signup, unique CPF and password reset passed');
}catch(error){console.log('screen: '+(await nodes()).map(n=>n.text||n.label).filter(Boolean).join(' / '));throw error;}
finally{console.log(requests.join('\n'));await qa.stop();gate.close();}
