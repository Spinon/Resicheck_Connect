import {feedbackCommand,feedbackNames,type FeedbackName} from '../../../packages/chat-client/src/feedback-command.ts';
import {membershipAdminCommand,type AdminCommand} from '../../../packages/chat-client/src/membership-admin.ts';
import {AUTH_DIAGNOSTIC_ORIGIN as origin} from './auth-diagnostic-http.ts';

const names=new Set<AdminCommand['name']>(['connect_account_exit_v1','admin_directory_lookup_v1','admin_personal_pending_v1','connect_moderation_menu_v1','review_connect_moderation_v1','confirm_connect_moderation_v1','admin_membership_menu_v1','admin_membership_company_v1','admin_membership_companies_v1','admin_membership_preview_v1',
  'admin_membership_apply_v1','read_staff_audit_v1']);
const allowedHeaders=new Set(['apikey','accept','authorization','content-profile','accept-profile','content-type']);
const unavailable=()=>Error('Administration connection unavailable');

// These two opt-ins share HTTP checks. Neither opt-in enables the other's RPCs.
export function createMembershipAdminFetch(nativeFetch:typeof fetch,publishableKey:string,existing:typeof fetch,
  enabled=false,feedbackEnabled=false,moderationEnabled=false):typeof fetch {
  if(typeof nativeFetch!=='function'||typeof existing!=='function'||typeof enabled!=='boolean'||
     typeof feedbackEnabled!=='boolean'||typeof moderationEnabled!=='boolean'||!/^sb_publishable_[A-Za-z0-9_-]{1,200}$/.test(publishableKey))throw unavailable();
  const prefix=origin+'/rest/v1/rpc/';
  return async(input,init)=>{
    if(typeof input!=='string')throw unavailable();
    const name=input.startsWith(prefix)?input.slice(prefix.length):'';
    const isFeedback=feedbackNames.includes(name as FeedbackName);
    if(!isFeedback&&!names.has(name as AdminCommand['name']))return existing(input,init);
    if(name.includes('_moderation_')&&!moderationEnabled)throw unavailable();
    if(isFeedback?!feedbackEnabled:!enabled)throw unavailable();
    try{
      if(!init||init.method!=='POST'||!(init.signal instanceof AbortSignal)||init.signal.aborted||
         init.redirect!=='error'||init.credentials!=='omit'||typeof init.body!=='string'||
         new TextEncoder().encode(init.body).byteLength>(isFeedback?8192:4096))throw unavailable();
      const headers=new Headers(init.headers);
      headers.forEach((_,k)=>{if(!allowedHeaders.has(k))throw unavailable();});
      const authorization=headers.get('authorization')??'';
      if(headers.get('apikey')!==publishableKey||headers.get('accept')!=='application/json'||
         headers.get('content-type')!=='application/json'||headers.get('accept-profile')!=='public'||
         headers.get('content-profile')!=='public'||!/^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(authorization)||
         authorization.startsWith('Bearer sb_'))throw unavailable();
      const params=JSON.parse(init.body);
      const command=isFeedback?feedbackCommand({name:name as FeedbackName,params}):membershipAdminCommand({name,params} as AdminCommand);
      if(JSON.stringify(command.params)!==init.body)throw unavailable();
      headers.set('Cache-Control','no-store');
      return await nativeFetch(input,{method:'POST',body:init.body,headers,signal:init.signal,
        credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
    }catch{throw unavailable();}
  };
}
