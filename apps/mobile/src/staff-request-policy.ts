import type {OwnMembership} from '../../../packages/chat-client/src/membership-directory.ts';
import type {StaffEmployerHint} from '../../../packages/chat-client/src/staff-employer.ts';
// Presentation guard only; the server checks current roles under account lock.
// A partial directory is insufficient to conclude there is no active employer.
export function staffRequestPolicy(members:readonly OwnMembership[],hasMore:boolean,companyId:string,employer?:StaffEmployerHint,staffCompanies?:'directory-v1'){
 const existing=members.find(m=>m.companyId===companyId&&m.role==='staff');
 if(existing?.state==='revoked')return Object.freeze({allowed:false,reason:'revoked' as const,message:'Seu vínculo de funcionário com esta empresa foi revogado.'});
 if(staffCompanies==='directory-v1'){
  if(hasMore)return Object.freeze({allowed:false,reason:'incomplete' as const,message:'Atualize seus vínculos antes de solicitar.'});
  if(existing?.state==='pending')return Object.freeze({allowed:false,reason:'pending' as const,message:'Seu pedido para esta empresa aguarda aprovação.'});
  if(existing?.state==='active')return Object.freeze({allowed:false,reason:'current-company' as const,message:'Você já é funcionário desta empresa.'});
  return Object.freeze({allowed:true,reason:null,message:null});
 }
 if(employer?.state==='unknown')return Object.freeze({allowed:false,reason:'unknown' as const,message:'Não foi possível conferir seu vínculo de funcionário. Atualize seus vínculos antes de solicitar.'});
 const active=employer?.state==='active'?employer:members.find(m=>m.role==='staff'&&m.state==='active');
 if(active){const prefix='companyAvailable'in active&&!active.companyAvailable?`Seu vínculo de funcionário com ${active.name} continua ativo, mas a empresa está indisponível.`:`Você já é funcionário de ${active.name}.`;return Object.freeze({allowed:false,reason:active.companyId===companyId?'current-company' as const:'other-company' as const,message:active.companyId===companyId?'Você já é funcionário desta empresa.':prefix+' Para solicitar vínculo de funcionário em outra empresa, o vínculo atual precisa ser encerrado.'});}
 if(hasMore)return Object.freeze({allowed:false,reason:'incomplete' as const,message:'Carregue todos os seus vínculos antes de solicitar como funcionário.'});
 return Object.freeze({allowed:true,reason:null,message:null});
}
