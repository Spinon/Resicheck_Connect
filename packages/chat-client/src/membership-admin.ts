// APP-266 candidate. UI hints are not authorization; the server verifies live
// session/AAL2 and global capabilities on every call. No credentials here.
export type AdminRole='staff'|'patient';export type AdminAction='activate'|'revoke'|'change_role';export type AdminStates=Readonly<{staff:'pending'|'active'|'revoked'|null;patient:'pending'|'active'|'revoked'|null}>;
export type AdminCompany=Readonly<{companyId:string;name:string;canReadAudit?:true;actions:readonly AdminAction[]}>;
export type AdminQuery=Readonly<{companyId:string;email:string;action:AdminAction;role:AdminRole;fromRole:AdminRole|null}>;
export type AdminPreview=AdminQuery&Readonly<{previewId:string;companyName:string;targetId:string;targetName:string;before:AdminStates;after:AdminStates;version:string;expiresAt:number}>;
export type AdminApply=Readonly<{previewId:string;operationId:string;companyId:string;targetId:string;version:string;reason:string}>;
export type AdminReceipt=Readonly<{operationId:string;companyId:string;targetId:string;action:AdminAction;before:AdminStates;after:AdminStates;changed:boolean;occurredAt:number}>;
type StaffAuditCommand = Readonly<{name:'read_staff_audit_v1';params:Readonly<{
  p_company:string; p_before:string|null; p_limit:number;
}>}>;
export type StaffAuditEvent = Readonly<{
  action:'staff-approved'|'staff-revoked'; before:'pending'|'active'|null;
  after:'active'|'revoked'|null; at:number;
}>;
export type StaffAuditPage = Readonly<{events:readonly StaffAuditEvent[]; next:string|null}>;
export type ModerationKind='account'|'company';
export type ModerationReview={p_kind:ModerationKind;p_target:string};
export type ModerationDecision=ModerationReview & {p_action:'suspend'|'ban'|'revoke';p_expected_revision:string;p_operation:string;p_reason:string;p_ends_at:string|null;p_confirmed:true};
type ModerationCommand={name:'connect_moderation_menu_v1';params:Record<string,never>}|
 {name:'review_connect_moderation_v1';params:ModerationReview}|{name:'confirm_connect_moderation_v1';params:ModerationDecision};
type PendingCommand={name:'admin_personal_pending_v1';params:{p_mode:'menu'}|{p_mode:'list';p_after:string|null}|{p_mode:'detail';p_subject:string;p_request:string}};
export type DirectoryKind='company'|'user';
export type DirectoryField='name'|'email'|'cnpj';
type DirectoryCommand={name:'admin_directory_lookup_v1';params:{p_kind:'menu'}|{p_kind:DirectoryKind;p_field:DirectoryField;p_query:string;p_after:string|null;p_id:string|null}};
export type ExitCommand={name:'connect_account_exit_v1';params:{p:Record<string,string>}};
export type AdminCommand=ExitCommand|DirectoryCommand|PendingCommand|ModerationCommand|StaffAuditCommand|Readonly<{name:'admin_membership_menu_v1';params:Readonly<Record<string,never>>}|{name:'admin_membership_company_v1';params:Readonly<{p_company:string}>}>|Readonly<{name:'admin_membership_companies_v1';params:Readonly<{p_after?:string}>}|{name:'admin_membership_preview_v1';params:Readonly<{p_company:string;p_email:string;p_action:AdminAction;p_role:AdminRole;p_from_role:AdminRole|null}>}|{name:'admin_membership_apply_v1';params:Readonly<{p_preview:string;p_operation:string;p_company:string;p_target:string;p_version:string;p_reason:string}>}>;
export type MembershipAdminRpc=(command:AdminCommand,signal:AbortSignal)=>Promise<Readonly<{data:unknown;error:null}|{data:null;error:Readonly<{code:string}>}>>;
export type AdminResult<T>=Readonly<{ok:true;value:T}|{ok:false;uncertain:boolean}>;
const fail=():never=>{throw Error('Membership administration unavailable');};export const adminUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
function obj(v:unknown,fields:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))return fail();const keys=Reflect.ownKeys(v);if(keys.length!==fields.length||keys.some(k=>typeof k!=='string'||!fields.includes(k)))return fail();return v as Record<string,unknown>;}
function text(v:unknown,max:number,min=1):v is string{return typeof v==='string'&&v===v.trim()&&[...v].length>=min&&[...v].length<=max&&!/[\u0000-\u001f\u007f]/.test(v);}
export function adminReason(v:unknown):v is string{return text(v,500,10);}
function role(v:unknown):v is AdminRole{return v==='staff'||v==='patient';}
export function adminQuery(v:AdminQuery):AdminQuery{obj(v,['companyId','email','action','role','fromRole']);const{companyId,email,action,role:r,fromRole}=v;if(!adminUuid(companyId)||!text(email,254)||!/^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)||!['activate','revoke','change_role'].includes(action)||!role(r)||(action==='change_role')!==(fromRole!==null)||fromRole!==null&&(!role(fromRole)||fromRole===r))return fail();return Object.freeze({companyId,email:email.toLowerCase(),action,role:r,fromRole});}
function applyInput(v:AdminApply):AdminApply{obj(v,['previewId','operationId','companyId','targetId','version','reason']);if(![v.previewId,v.operationId,v.companyId,v.targetId].every(adminUuid)||!/^[a-f0-9]{64}$/.test(v.version)||!adminReason(v.reason))return fail();return Object.freeze({...v});}
const auditCursor = (v:unknown):v is string => typeof v==='string' && /^[0-9a-f]{32}$/.test(v);
function auditCommand(p:StaffAuditCommand['params']):StaffAuditCommand {
  obj(p,['p_company','p_before','p_limit']);
  if(!adminUuid(p.p_company) || (p.p_before!==null && !auditCursor(p.p_before))
    || !Number.isInteger(p.p_limit) || p.p_limit<1 || p.p_limit>50) return fail();
  return Object.freeze({name:'read_staff_audit_v1',params:Object.freeze({
    p_company:p.p_company,p_before:p.p_before,p_limit:p.p_limit,
  })});
}
function auditPage(raw:unknown,params:StaffAuditCommand['params']):StaffAuditPage {
  const page=obj(raw,['events','next']);
  if(!Array.isArray(page.events) || page.events.length>params.p_limit ||
    (page.next!==null && (!auditCursor(page.next) || page.next===params.p_before || page.events.length!==params.p_limit))) return fail();
  const events=page.events.map((rawEvent):StaffAuditEvent=>{
    const {action,before,after,at}=obj(rawEvent,['action','before','after','at']);
    if(action!=='staff-approved' && action!=='staff-revoked') return fail();
    const stamp=time(at);
    if(before===null && after===null) return Object.freeze({action,before,after,at:stamp});
    if(action==='staff-approved' && before==='pending' && after==='active' ||
       action==='staff-revoked' && (before==='pending' || before==='active') && after==='revoked')
      return Object.freeze({action,before,after,at:stamp});
    return fail();
  });
  return Object.freeze({events:Object.freeze(events),next:page.next});
}
export function membershipAdminCommand(v:AdminCommand):AdminCommand{obj(v,['name','params']);
 if(v.name==='review_connect_moderation_v1'||v.name==='confirm_connect_moderation_v1'){
  const keys=['p_kind','p_target'];
  if(v.name==='confirm_connect_moderation_v1')keys.push('p_action','p_expected_revision','p_operation','p_reason','p_ends_at','p_confirmed');
  obj(v.params,keys);
  if(!['account','company'].includes(v.params.p_kind)||!adminUuid(v.params.p_target))return fail();
  if(v.name==='confirm_connect_moderation_v1'){
   const p=v.params;
   if(!['ban','suspend','revoke'].includes(p.p_action)||!adminUuid(p.p_operation)||!/^\d{1,19}$/.test(p.p_expected_revision)
     ||!text(p.p_reason,500)||p.p_confirmed!==true||(p.p_action==='suspend'?
       typeof p.p_ends_at!=='string'||!Number.isFinite(Date.parse(p.p_ends_at)):p.p_ends_at!==null))return fail();
  }
  return v;
 }
 if(v.name==='admin_directory_lookup_v1'){
  const p=v.params;
  if(p.p_kind==='menu'){obj(p,['p_kind']);return v;}
  obj(p,['p_kind','p_field','p_query','p_after','p_id']);
  if(!['company','user'].includes(p.p_kind)||!(p.p_field==='name'||p.p_field===(p.p_kind==='company'?'cnpj':'email'))||
    typeof p.p_query!=='string'||p.p_query.trim().length<2||p.p_query.length>254||
    (p.p_after!==null&&!adminUuid(p.p_after))||(p.p_id!==null&&!adminUuid(p.p_id))||(p.p_id&&p.p_after))return fail();
  return v;
 }
 if(v.name==='admin_personal_pending_v1'){
  const p=v.params;
  if(p.p_mode==='menu'){obj(p,['p_mode']);return v;}
  if(p.p_mode==='list'){obj(p,['p_mode','p_after']);if(p.p_after===null||adminUuid(p.p_after))return v;}
  if(p.p_mode==='detail'){obj(p,['p_mode','p_subject','p_request']);if(adminUuid(p.p_subject)&&adminUuid(p.p_request))return v;}
  return fail();
 }
 if(v.name==='connect_account_exit_v1'){
   obj(v.params,['p']);
   const p=v.params.p;
   const fields:Record<string,string[]>={
     menu:[],list:[],people:['company','name'],offer:['company','target','method'],withdraw:['id'],
     accept:p?.token?['id','token']:['id'],decline:p?.token?['id','token']:['id'],link:['token'],
     lookup:['name'],review:p?.target?['target','reason']:[],confirm:['review','phrase']
   };
   if(!p||typeof p.action!=='string'||!Object.prototype.hasOwnProperty.call(fields,p.action))return fail();
   obj(p,['action',...fields[p.action]!]);
   for(const [k,x] of Object.entries(p)){
     if(typeof x!=='string'||x.length>300||/[\u0000-\u001f]/.test(x))return fail();
     if(['company','target','review','id'].includes(k)&&!adminUuid(x))return fail();
     if(k==='token'&&!/^[a-f0-9]{64}$/.test(x))return fail();
     if(k==='method'&&!['link','list'].includes(x))return fail();
   }
   return {name:v.name,params:{p:{...p}}};
 }
 if(v.name==='connect_moderation_menu_v1'){obj(v.params,[]);return {name:v.name,params:{}};}
 if(v.name==='admin_membership_menu_v1'){obj(v.params,[]);return {name:v.name,params:{}};}
 if(v.name==='admin_membership_company_v1'){obj(v.params,['p_company']);if(!adminUuid(v.params.p_company))return fail();return {name:v.name,params:{p_company:v.params.p_company}};}
 if(v.name==='read_staff_audit_v1')return auditCommand(v.params);if(v.name==='admin_membership_companies_v1'){const after=v.params.p_after;obj(v.params,after===undefined?[]:['p_after']);if(after!==undefined&&!adminUuid(after))return fail();return Object.freeze({name:v.name,params:Object.freeze(after?{p_after:after}:{})});}if(v.name==='admin_membership_preview_v1'){const p=obj(v.params,['p_company','p_email','p_action','p_role','p_from_role']),q=adminQuery({companyId:p.p_company as string,email:p.p_email as string,action:p.p_action as AdminAction,role:p.p_role as AdminRole,fromRole:p.p_from_role as AdminRole|null});return Object.freeze({name:v.name,params:Object.freeze({p_company:q.companyId,p_email:q.email,p_action:q.action,p_role:q.role,p_from_role:q.fromRole})});}if(v.name==='admin_membership_apply_v1'){const p=obj(v.params,['p_preview','p_operation','p_company','p_target','p_version','p_reason']),a=applyInput({previewId:p.p_preview as string,operationId:p.p_operation as string,companyId:p.p_company as string,targetId:p.p_target as string,version:p.p_version as string,reason:p.p_reason as string});return Object.freeze({name:v.name,params:Object.freeze({p_preview:a.previewId,p_operation:a.operationId,p_company:a.companyId,p_target:a.targetId,p_version:a.version,p_reason:a.reason})});}return fail();}
function states(v:unknown):AdminStates{const p=obj(v,['staff','patient']);if([p.staff,p.patient].some(x=>x!==null&&!['pending','active','revoked'].includes(x as string)))return fail();return Object.freeze({staff:p.staff,patient:p.patient})as AdminStates;}
const equal=(a:AdminStates,b:AdminStates)=>a.staff===b.staff&&a.patient===b.patient;
function time(v:unknown):number{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v))return fail();const n=Date.parse(v);const normalized=v.replace(/\+00:00$/,'Z').replace(/(?:\.(\d{1,6}))?Z$/,(_,f:string|undefined)=>'.'+(f??'').padEnd(3,'0').slice(0,3)+'Z');if(!Number.isFinite(n)||new Date(n).toISOString()!==normalized)return fail();return n;}
function companies(raw:unknown):readonly AdminCompany[]{const v=obj(raw,['companies']);if(!Array.isArray(v.companies)||v.companies.length>50)return fail();const seen=new Set<string>();return Object.freeze(v.companies.map(item=>{const hasAudit=Object.hasOwn(item??{},'canReadAudit');
    const fields=['companyId','name','actions'];
    const c=obj(item,hasAudit?[...fields,'canReadAudit']:fields);
    if(hasAudit && c.canReadAudit!==true)return fail();
    const actions=c.actions;if(!Array.isArray(actions)||actions.length>3||actions.some(x=>!['activate','revoke','change_role'].includes(x))||new Set(actions).size!==actions.length)return fail();if(!adminUuid(c.companyId)||!text(c.name,160)||seen.has(c.companyId))return fail();seen.add(c.companyId);return Object.freeze({companyId:c.companyId,name:c.name,...(hasAudit?{canReadAudit:true as const}:{}),actions:Object.freeze([...actions] as AdminAction[])});}));}
function preview(raw:unknown,q:AdminQuery,user:string,now:number):AdminPreview{const p=obj(raw,['previewId','companyId','companyName','targetId','targetName','email','action','role','fromRole','before','after','version','expiresAt']);if(!adminUuid(p.previewId)||!adminUuid(p.targetId)||p.targetId===user||p.companyId!==q.companyId||p.email!==q.email||p.action!==q.action||p.role!==q.role||p.fromRole!==q.fromRole||!text(p.companyName,160)||!text(p.targetName,160)||typeof p.version!=='string'||!/^[a-f0-9]{64}$/.test(p.version))return fail();const before=states(p.before),after=states(p.after),expected={...before,[q.role]:q.action==='revoke'?'revoked':'active'}as AdminStates;if(q.fromRole)(expected as {staff:unknown;patient:unknown})[q.fromRole]='revoked';const expiresAt=time(p.expiresAt);if(expiresAt<=now||expiresAt>now+125000||!equal(after,expected))return fail();return Object.freeze({...q,previewId:p.previewId,companyName:p.companyName,targetId:p.targetId,targetName:p.targetName,before,after,version:p.version,expiresAt});}
function receipt(raw:unknown,a:AdminApply,p:AdminPreview):AdminReceipt{const v=obj(raw,['operationId','companyId','targetId','action','before','after','changed','occurredAt']),before=states(v.before),after=states(v.after);if(v.operationId!==a.operationId||v.companyId!==a.companyId||v.targetId!==a.targetId||v.action!==p.action||!equal(before,p.before)||!equal(after,p.after)||v.changed!==!equal(before,after))return fail();return Object.freeze({operationId:a.operationId,companyId:a.companyId,targetId:a.targetId,action:p.action,before,after,changed:v.changed as boolean,occurredAt:time(v.occurredAt)});}
export function createMembershipAdminAdapter(d:Readonly<{userId:string;rpc:MembershipAdminRpc;current:()=>boolean;now:()=>number}>){if(!adminUuid(d.userId))throw Error('Membership administration unavailable');let closed=false,physical=false,interrupt:(()=>void)|null=null;const active=()=>{try{return !closed&&d.current()===true;}catch{return false;}};
 async function call<T>(command:AdminCommand,write:boolean,decode:(v:unknown)=>T,signal:AbortSignal):Promise<AdminResult<T>>{if(!active()||physical||signal.aborted)return{ok:false,uncertain:false};physical=true;const ac=new AbortController();let sent=false,aborted=false,resolve!:(v:AdminResult<T>)=>void;const stopped=new Promise<AdminResult<T>>(r=>resolve=r),error=()=>Object.freeze({ok:false as const,uncertain:write&&sent}),stop=()=>{aborted=true;ac.abort();resolve(error());};interrupt=stop;signal.addEventListener('abort',stop,{once:true});const work=Promise.resolve().then(async():Promise<AdminResult<T>>=>{if(!active()||aborted||signal.aborted)return error();sent=true;try{const r=await d.rpc(command,ac.signal);if(!active()||aborted||r.error!==null)return error();const value=decode(r.data);return active()&&!aborted?Object.freeze({ok:true,value}):error();}catch{return error();}}).finally(()=>{physical=false;signal.removeEventListener('abort',stop);if(interrupt===stop)interrupt=null;});return Promise.race([work,stopped]);}
 async function readStaffAudit(companyId:string,before:string|null,limit:number,signal:AbortSignal):Promise<AdminResult<StaffAuditPage>> {
  let command:StaffAuditCommand;
  try { command=auditCommand({p_company:companyId,p_before:before,p_limit:limit}); }
  catch { return {ok:false,uncertain:false}; }
  return call(command,false,raw=>auditPage(raw,command.params),signal);
 }
 async function listCompanies(signal:AbortSignal):Promise<AdminResult<readonly AdminCompany[]>> {
  const result:AdminCompany[]=[];
  let after:string|undefined;
  do {
    const cursor:string|undefined=after;
    const page=await call({name:'admin_membership_companies_v1',params:cursor?{p_after:cursor}:{}},false,raw=>{
      const continued=typeof raw==='object' && raw!==null && Object.hasOwn(raw,'next');
      const data=obj(raw,continued?['companies','next']:['companies']);
      const items=companies({companies:data.companies});
      if(continued && (items.length!==50 || data.next!==items.at(-1)?.companyId))return fail();
      if(cursor || continued){
        let previous=cursor??'';
        for(const item of items){
          if(item.companyId<=previous)return fail();
          previous=item.companyId;
        }
      }
      return {items,next:continued?items.at(-1)?.companyId:undefined};
    },signal);
    if(!page.ok)return page;
    result.push(...page.value.items);
    after=page.value.next;
  } while(after);
  return {ok:true,value:Object.freeze(result)};
 }
 async function company(signal:AbortSignal,reference:string):Promise<AdminResult<readonly AdminCompany[]>> {
  if(!adminUuid(reference))return {ok:false,uncertain:false};
  return call({name:'admin_membership_company_v1',params:{p_company:reference}},false,raw=>{
    const result=companies({companies:[raw]});
    if(result[0].companyId!==reference)return fail();
    return result;
  },signal);
 }
 return Object.freeze({available:(signal:AbortSignal)=>call({name:'admin_membership_menu_v1',params:{}},false,
   data=>typeof data==='boolean'?data:fail(),signal),company,readStaffAudit,companies:listCompanies,preview:(q:AdminQuery,s:AbortSignal)=>{let query;try{query=adminQuery(q);}catch{return Promise.resolve({ok:false as const,uncertain:false});}return call(membershipAdminCommand({name:'admin_membership_preview_v1',params:{p_company:query.companyId,p_email:query.email,p_action:query.action,p_role:query.role,p_from_role:query.fromRole}}),false,v=>preview(v,query,d.userId,d.now()),s);},apply:(input:AdminApply,p:AdminPreview,s:AbortSignal)=>{let a;try{a=applyInput(input);if(a.previewId!==p.previewId||a.companyId!==p.companyId||a.targetId!==p.targetId||a.version!==p.version)throw Error();}catch{return Promise.resolve({ok:false as const,uncertain:false});}return call(membershipAdminCommand({name:'admin_membership_apply_v1',params:{p_preview:a.previewId,p_operation:a.operationId,p_company:a.companyId,p_target:a.targetId,p_version:a.version,p_reason:a.reason}}),true,v=>receipt(v,a,p),s);},close(){closed=true;interrupt?.();}});
}
