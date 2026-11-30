import{adminUuid,createMembershipAdminAdapter}from'../../../packages/chat-client/src/membership-admin.ts';import{createMembershipAdminSessionHost,type MembershipAdminLease}from'./membership-admin-session.ts';import type{MembershipAdminHost}from'./membership-admin-host.ts';
export type MembershipAdminEntryView=Readonly<{available:boolean;checking:boolean;open:boolean;host:MembershipAdminHost|null;notice:string|null}>;
export const closedMembershipAdminEntry:MembershipAdminEntryView=Object.freeze({available:false,checking:false,open:false,host:null,notice:null});
type Auth={snapshot:()=>Readonly<{status:string}>;currentLease:()=>MembershipAdminLease|null;subscribe:(fn:()=>void)=>()=>void};
// available() checks eligibility without reading company rows (AAL2, live session and global capability),
// not a role inferred from metadata or UI. Every open rechecks it. Hiding the
// entry is presentation only; the existing SQL guards authorize every operation.
export function createMembershipAdminEntry(d:Readonly<{enabled?:boolean;auth:Auth;now:()=>number;schedule:(fn:()=>void,ms:number)=>()=>void;timeoutMs:number;createId:()=>string}>){let disposed=false,paused=false,epoch=0,lease:MembershipAdminLease|null=null,adapter:ReturnType<typeof createMembershipAdminAdapter>|null=null,job:AbortController|null=null,timeout=()=>{},host:MembershipAdminHost|null=null,pending:MembershipAdminHost|null=null;let view=closedMembershipAdminEntry;const listeners=new Set<()=>void>();const live=()=>{try{return !disposed&&!paused&&d.enabled===true&&lease!==null&&d.auth.snapshot().status==='authenticated'&&d.auth.currentLease()===lease;}catch{return false;}};function put(change:Partial<MembershipAdminEntryView>){view=Object.freeze({...view,...change});for(const f of[...listeners])try{f();}catch{}}
 function retire(){epoch++;pending?.close();pending=null;job?.abort();job=null;timeout();adapter?.close();adapter=null;host?.close();host=null;view=closedMembershipAdminEntry;}
 async function probe(){if(!live()||!adapter)return;const token=epoch,ac=new AbortController();job=ac;put({checking:true,available:false});timeout=d.schedule(()=>ac.abort(),d.timeoutMs);const r=await adapter.available(ac.signal);if(token!==epoch||!live())return;timeout();job=null;put({checking:false,available:r.ok&&r.value});}
 function sync(){if(disposed)return;let next:MembershipAdminLease|null=null;try{if(!paused&&d.enabled===true&&d.auth.snapshot().status==='authenticated')next=d.auth.currentLease();}catch{}if(next===lease)return;retire();lease=next;put({});if(next?.membershipAdmin){const captured=next,rpc=next.membershipAdmin;adapter=createMembershipAdminAdapter({userId:captured.userId,rpc,current:()=>live()&&lease===captured,now:d.now});void probe();}}
 const stop=d.auth.subscribe(sync);sync();
 return Object.freeze({snapshot:()=>live()?view:closedMembershipAdminEntry,subscribe:(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};},
 begin(){if(!live()||!view.available||view.checking||view.open)return;put({open:true,notice:null});},
 async open(reference?:string){
  if(!live()||!view.available||view.checking||host||!lease?.membershipAdmin)return false;
  if(reference!==undefined&&!adminUuid(reference)){
   put({notice:'Informe uma referência de empresa válida.'});
   return false;
  }
  const captured=lease,token=epoch;
  put({checking:true,notice:null});
  const next=createMembershipAdminSessionHost({...d,enabled:true,companyReference:reference,lease:captured,
   currentLease:()=>live()?d.auth.currentLease():null,subscribeLease:d.auth.subscribe});
  pending=next;
  await next.load();
  if(token!==epoch||!live()){next.close();return false;}
  pending=null;
  const result=next.snapshot();
  if(result.phase!=='editing'||result.companies.length===0){
   next.close();
   put({checking:false,available:reference!==undefined,notice:'Não foi possível abrir essa consulta nesta sessão.'});
   return false;
  }
  host=next;
  put({checking:false,open:true,host});
  return true;
 },
 leave(){if(!view.open)return true;const phase=host?.snapshot().phase;if(phase==='applying'||phase==='uncertain'){put({notice:'Confira a alteração pendente antes de sair desta área.'});return false;}epoch++;pending?.close();pending=null;host?.close();host=null;put({checking:false,open:false,host:null,notice:null});return true;},
 suspend(){paused=true;retire();lease=null;put({});},resume(){paused=false;sync();},close(){if(disposed)return;disposed=true;stop();retire();lease=null;listeners.clear();}});
}
export type MembershipAdminEntry=ReturnType<typeof createMembershipAdminEntry>;
