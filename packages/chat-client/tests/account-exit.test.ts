import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {membershipAdminCommand} from '../src/membership-admin.ts';
const validate=(p:Record<string,string>)=>membershipAdminCommand({name:'connect_account_exit_v1',params:{p}}).params;
const company=randomUUID(),target=randomUUID(),id=randomUUID(),review=randomUUID();
test('APP-199: a proposta e a decisão são comandos diferentes',()=>{
 for(const method of ['list','link']){
   const p={action:'offer',company,target,method};
   assert.deepEqual(validate(p),{p});
 }
 const p={action:'accept',id,token:'a'.repeat(64)};
 assert.deepEqual(validate(p),{p});
 assert.throws(()=>validate({...p,company}));
 assert.throws(()=>validate({...p,token:'curto'}));
 assert.throws(()=>validate({action:'offer',company,target,method:'immediate'}));
});
test('APP-199: revisão própria ou administrativa e ato final sem troca de alvo',()=>{
 const samples:Record<string,string>[]=[{action:'review'},{action:'review',target,reason:'Exemplo de auditoria'},
                 {action:'confirm',review,phrase:'EXCLUIR MINHA CONTA'}];
 for(const p of samples){
   assert.deepEqual(validate(p),{p});
 }
 assert.throws(()=>validate({action:'review',target}));
 assert.throws(()=>validate({action:'confirm',review,phrase:'EXCLUIR CONTA',target}));
 assert.throws(()=>validate({action:'confirm',review,phrase:'EXCLUIR CONTA',reason:'Outro motivo'}));
});
test('APP-199: rejeitar ações estranhas e parâmetros extras',()=>{
 assert.throws(()=>validate({action:'delete'}));
 assert.throws(()=>validate({action:'list',target}));
 assert.throws(()=>validate({action:'lookup',name:'x'.repeat(301)}));
 assert.throws(()=>validate({action:'people',company:'',name:''}));
});