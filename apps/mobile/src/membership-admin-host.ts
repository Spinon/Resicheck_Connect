import{createMembershipAdminAdapter,adminUuid,adminReason,adminQuery,type AdminRole,type AdminAction,type AdminCompany,type AdminPreview,type StaffAuditPage,type AdminReceipt,type AdminApply,type MembershipAdminRpc}from'../../../packages/chat-client/src/membership-admin.ts';
type Draft=Readonly<{email:string;action:AdminAction;role:AdminRole;fromRole:AdminRole|null;reason:string}>;
export type MembershipAdminView=Readonly<{auditPage?:StaffAuditPage|null;phase:'audit'|'audit-loading'|'closed'|'idle'|'loading'|'editing'|'reviewing'|'review'|'applying'|'uncertain'|'saved'|'unavailable';companies:readonly AdminCompany[];companyId:string|null;draft:Draft;preview:AdminPreview|null;receipt:AdminReceipt|null;notice:string|null}>;
const emptyDraft=(action:AdminAction='activate'):Draft=>Object.freeze({email:'',action,role:'staff',fromRole:null,reason:''});
// Explicit opt-in local candidate. The current callback is a lifetime guard,
// never proof of authority. Server session/MFA/grants remain mandatory.
export function createMembershipAdminHost(d:Readonly<{companyReference?:string;enabled?:boolean;userId:string;rpc:MembershipAdminRpc;current:()=>boolean;now:()=>number;schedule:(f:()=>void,ms:number)=>()=>void;timeoutMs:number;createId:()=>string}>){
 if(!Number.isSafeInteger(d.timeoutMs)||d.timeoutMs<1||d.timeoutMs>60000)throw Error('Administration unavailable');
 const adapter=createMembershipAdminAdapter(d);let closed=d.enabled!==true,revision=0,task:AbortController|null=null,cancelTimeout=()=>{},cancelExpiry=()=>{},attempt:AdminApply|null=null;
 const listeners=new Set<()=>void>();let view:MembershipAdminView=Object.freeze({phase:closed?'closed':'idle',companies:Object.freeze([]),companyId:null,draft:emptyDraft(),preview:null,receipt:null,notice:null});
 const live=()=>{try{return !closed&&d.current()===true;}catch{return false;}};
 function put(change:Partial<MembershipAdminView>,notify=true){view=Object.freeze({...view,...change});if(notify)for(const f of[...listeners])try{f();}catch{}}
 function close(notify=true){closed=true;revision++;task?.abort();task=null;cancelTimeout();cancelExpiry();attempt=null;adapter.close();put({phase:'closed',auditPage:null,companies:Object.freeze([]),companyId:null,draft:emptyDraft(),preview:null,receipt:null,notice:null},notify);}
 const current=()=>{if(live())return true;close();return false;};
 async function run<T>(write:boolean,fn:(s:AbortSignal)=>Promise<T>,done:(r:T)=>void){if(!current())return;const token=++revision,ac=new AbortController();task=ac;cancelTimeout=d.schedule(()=>{if(token!==revision)return;ac.abort();if(view.phase==='audit-loading'){auditUnavailable();return;}put({phase:write?'uncertain':view.companies.length?'editing':'unavailable',notice:write?'A confirmação não chegou. Confira o mesmo pedido antes de fazer outra alteração.':'A consulta demorou. Tente consultar novamente.'});},d.timeoutMs);try{const result=await fn(ac.signal);if(token!==revision||!current())return;if(!ac.signal.aborted)done(result);}catch{if(token===revision&&current()&&view.phase==='audit-loading')auditUnavailable();else if(token===revision&&current())put({phase:write?'uncertain':view.companies.length?'editing':'unavailable',notice:write?'A confirmação não chegou. Confira o mesmo pedido antes de fazer outra alteração.':'Não foi possível consultar. Confira o acesso e tente novamente.'});}finally{if(token===revision){cancelTimeout();task=null;}}}
 const permitted=(id:string|null)=>view.companies.find(c=>c.companyId===id)?.actions??[];
 function edit(change:Partial<Draft>){if(!current()||view.phase!=='editing')return false;const keys=Reflect.ownKeys(change);if(keys.some(k=>typeof k!=='string'||!['email','action','role','fromRole','reason'].includes(k)))return false;const next={...view.draft,...change};if(typeof next.email!=='string'||next.email.length>254||typeof next.reason!=='string'||next.reason.length>1000||!permitted(view.companyId).includes(next.action)||!['staff','patient'].includes(next.role)||next.fromRole!==null&&!['staff','patient'].includes(next.fromRole))return false;if(next.action!=='change_role')next.fromRole=null;put({draft:Object.freeze(next),notice:null});return true;}
 async function apply(same:boolean){if(!current()||!view.preview||!['review','uncertain'].includes(view.phase))return;if(!same){if(view.phase!=='review'||d.now()>=view.preview.expiresAt){cancelExpiry();put({phase:'editing',preview:null,notice:'A revisão expirou. Consulte a conta novamente.'});return;}let operationId:string;try{operationId=d.createId();}catch{put({notice:'Não foi possível preparar a confirmação.'});return;}if(!adminUuid(operationId)){put({notice:'Não foi possível preparar a confirmação.'});return;}attempt=Object.freeze({previewId:view.preview.previewId,operationId,companyId:view.preview.companyId,targetId:view.preview.targetId,version:view.preview.version,reason:view.draft.reason});}if(!attempt)return;const command=attempt,preview=view.preview;cancelExpiry();put({phase:'applying',notice:null});await run(true,s=>adapter.apply(command,preview,s),r=>{if(r.ok){attempt=null;put({phase:'saved',receipt:r.value,notice:r.value.changed?'Vínculo atualizado. O histórico foi preservado.':'O vínculo já estava nessa situação.'});}else put({phase:same||r.uncertain?'uncertain':'review',notice:r.uncertain?'A confirmação não chegou. Conferir reutiliza o mesmo pedido, sem criar outro.':'Não foi possível iniciar a confirmação. Consulte o acesso.'});});}

 async function showAudit(next:boolean){
  if(!current() || (next?view.phase!=='audit':!['editing','audit'].includes(view.phase)))return;
  const company=view.companies.find(c=>c.companyId===view.companyId);
  const before=next?view.auditPage?.next:null;
  if(company?.canReadAudit!==true || (next&&!before))return;
  put({phase:'audit-loading',notice:null,auditPage:null});
  await run(false,signal=>adapter.readStaffAudit(company.companyId,before??null,20,signal),result=>{
   if(result.ok)put({phase:'audit',auditPage:result.value});
   else auditUnavailable();
  });
 }
 function auditUnavailable(){
  put({phase:'unavailable',auditPage:null,companies:[],companyId:null,notice:'Não foi possível confirmar o acesso à auditoria. Consulte novamente as empresas.'});
 }
 return Object.freeze({
 openAudit:()=>showAudit(false), nextAuditPage:()=>showAudit(true),
 leaveAudit(){
  if(!current()||!['audit','audit-loading'].includes(view.phase))return;
  revision++;task?.abort();task=null;cancelTimeout();
  put({phase:'editing',auditPage:null,notice:null});
 },
 readStaffAudit(companyId:string,before:string|null,limit:number,signal:AbortSignal){
  if(!current())return Promise.resolve({ok:false as const,uncertain:false});
  return adapter.readStaffAudit(companyId,before,limit,signal);
 },
 snapshot:()=>{if(!live()&&view.phase!=='closed')close(false);return view;},subscribe:(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};},
 async load(){if(!current()||!['idle','editing','saved','unavailable'].includes(view.phase))return;cancelExpiry();attempt=null;put({phase:'loading',companies:Object.freeze([]),preview:null,receipt:null,notice:null,draft:emptyDraft(),companyId:null});const reference=d.companyReference;
 await run(false,s=>reference===undefined?adapter.companies(s):adapter.company(s,reference),r=>{
 if(r.ok)put({phase:'editing',companies:r.value,companyId:reference??null,draft:emptyDraft(reference===undefined?undefined:r.value[0]?.actions[0]),notice:r.value.length?null:'Nenhuma empresa disponível para este acesso.'});else put({phase:'unavailable',companies:Object.freeze([]),notice:'Use uma conta de administração autorizada com verificação em duas etapas.'});});},
 chooseCompany(id:string){if(!current()||view.phase!=='editing'||!view.companies.some(c=>c.companyId===id))return false;cancelExpiry();attempt=null;put({companyId:id,draft:emptyDraft(permitted(id)[0]),preview:null,receipt:null,notice:null});return true;},edit,
 async review(){if(!current()||view.phase!=='editing'||!view.companyId||!permitted(view.companyId).includes(view.draft.action))return;let q;try{q=adminQuery({companyId:view.companyId,email:view.draft.email,action:view.draft.action,role:view.draft.role,fromRole:view.draft.fromRole});if(!adminReason(view.draft.reason))throw Error();}catch{put({notice:'Informe um e-mail exato, os papéis da alteração e um motivo de 10 a 500 caracteres.'});return;}put({phase:'reviewing',preview:null,receipt:null,notice:null});await run(false,s=>adapter.preview(q,s),r=>{if(!r.ok){put({phase:'editing',notice:'Não foi possível revisar essa conta e operação. Confira os dados e seu acesso.'});return;}put({phase:'review',preview:r.value});const token=revision;cancelExpiry=d.schedule(()=>{if(token===revision&&view.phase==='review'){put({phase:'editing',preview:null,notice:'A revisão expirou. Consulte a conta novamente.'});}},Math.max(0,r.value.expiresAt-d.now()));});},
 correct(){if(!current()||view.phase!=='review')return false;revision++;cancelExpiry();attempt=null;put({phase:'editing',preview:null,receipt:null,notice:null});return true;},confirm:()=>apply(false),reconcile:()=>view.phase==='uncertain'?apply(true):Promise.resolve(),
 newReview(){if(!current()||view.phase!=='saved')return false;attempt=null;put({phase:'editing',preview:null,receipt:null,draft:emptyDraft(permitted(view.companyId)[0]),notice:null});return true;},close:()=>close()});
}
export type MembershipAdminHost=ReturnType<typeof createMembershipAdminHost>;
