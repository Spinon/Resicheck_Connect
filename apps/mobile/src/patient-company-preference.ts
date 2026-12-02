import type {OwnMembership} from '../../../packages/chat-client/src/membership-directory.ts';

export type CompanyPreferenceStore={read:(key:string)=>string|null;write:(key:string,value:string)=>void};
const uuid=(id:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const choose='choose';
/** Only a complete, successful directory can infer the first company or retire
 * an old preference. A directory refresh never opens a chat. */
export function patientCompanyPreference(store:CompanyPreferenceStore,user:string,members:readonly OwnMembership[],
 complete:boolean,requested?:string):string|null {
 if(!uuid(user))return null;
 const key='connect-patient-company-v1-'+user;
 const active=members.filter(m=>m.role==='patient'&&m.state==='active'&&uuid(m.companyId)&&m.conversationId&&uuid(m.conversationId));
 const value=(m:OwnMembership)=>m.companyId+'/'+m.conversationId;
 try{
  const saved=store.read(key);
  if(requested!==undefined){
   const match=active.find(m=>m.companyId===requested);
   if(!match)return null;
   store.write(key,value(match));return match.companyId;
  }
  const match=active.find(m=>value(m)===saved);
  if(match)return match.companyId;
  if(!complete)return null;
  if(saved===null&&active.length===1){
   store.write(key,value(active[0]));return active[0].companyId;
  }
  if(saved!==choose&&(saved!==null||active.length>1))store.write(key,choose);
 }catch{ /* An unreadable preference requires an explicit destination. */ }
 return null;
}

type Directory=Readonly<{stage:string;busy:boolean;directoryLoaded:boolean;patientDefault:string|null;members:readonly OwnMembership[]}>;
/** Invoked only by an explicit visit to Conversas. Leave mixed-role navigation
 * to the existing role chooser. Selection itself checks the current lease. */
export function openPatientDefault(host:{snapshot:()=>Directory;selectPatient:(id:string)=>boolean}):'conversations'|'companies'|null{
 const view=host.snapshot();
 if(view.members.some(m=>m.state==='active'&&m.role!=='patient'))return null;
 if(view.stage==='ready'&&!view.busy&&view.directoryLoaded&&view.patientDefault&&host.selectPatient(view.patientDefault))return 'conversations';
 return 'companies';
}
