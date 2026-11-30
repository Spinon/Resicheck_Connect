import type {MembershipAdminRpc} from './membership-admin.ts';

export const feedbackNames=['submit_connect_feedback_v1','summary_connect_feedback_v1','list_connect_feedback_v1','page_connect_feedback_v1',
  'open_connect_feedback_v1','triage_connect_feedback_v1'] as const;
export type FeedbackName=typeof feedbackNames[number];
export type FeedbackCommand={name:FeedbackName;params:Record<string,unknown>};
export type FeedbackRpc=(command:FeedbackCommand,signal:AbortSignal)=>ReturnType<MembershipAdminRpc>;
export function feedbackCommand(c:FeedbackCommand){
  const p=c.params, id=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
  if(!p||typeof p!=='object'||Array.isArray(p))throw Error('Invalid feedback command');
  const keys=(...expected:string[])=>Object.keys(p).length===expected.length&&expected.every(k=>Object.hasOwn(p,k));
  let valid=false;
  switch(c.name){
    case 'summary_connect_feedback_v1':case 'list_connect_feedback_v1':valid=keys();break;
    case 'page_connect_feedback_v1':
      valid=(p.p_before===null||id(p.p_before)) && (keys('p_before') ||
        (keys('p_before','p_query','p_category','p_read','p_resolved')
          && (p.p_query===null||typeof p.p_query==='string'&&Array.from(p.p_query).length<=160)
          && (p.p_category===null||p.p_category==='bug'||p.p_category==='suggestion')
          && (p.p_read===null||typeof p.p_read==='boolean') && (p.p_resolved===null||typeof p.p_resolved==='boolean')));
      break;
    case 'open_connect_feedback_v1':valid=keys('p_id')&&id(p.p_id);break;
    case 'triage_connect_feedback_v1':valid=keys('p_id','p_action')&&id(p.p_id)&&typeof p.p_action==='string'&&['resolve','unread','reopen'].includes(p.p_action);break;
    case 'submit_connect_feedback_v1':
      valid=keys('p_request','p_category','p_subject','p_description')&&id(p.p_request)&&typeof p.p_category==='string'&&['bug','suggestion'].includes(p.p_category)
        &&(p.p_subject===null||typeof p.p_subject==='string'&&Array.from(p.p_subject).length<=160)
        &&typeof p.p_description==='string'&&!!p.p_description.trim()&&Array.from(p.p_description).length<=1000;break;
  }
  if(!valid)throw Error('Invalid feedback command');
  return c;
}
