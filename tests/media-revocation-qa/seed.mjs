import {north,south,chat,otherChat,message,attachment,photo,hash,email} from './photo.mjs';
export function seed(){
  const actor=role=>"(select id from auth.users where email='"+email(role)+"')";
  const staff=actor('staff'), manager=actor('manager'), patient=actor('patient');
  const digest="decode('"+hash(photo)+"','hex')";
  return `begin;
    insert into public.profiles values (${staff},'Funcionário QA'),(${manager},'Gestor QA'),(${patient},'Cliente QA');
    insert into private.accounts(user_id,state) select id,'active' from public.profiles;
    insert into public.companies(id,name) values ('${north}','Norte'),('${south}','Sul');
    insert into private.company_controls(company_id,state) values ('${north}','active'),('${south}','active');
    insert into public.memberships values ('${north}',${manager},'manager','active'),
      ('${north}',${staff},'staff','active'),('${south}',${staff},'staff','active'),
      ('${north}',${patient},'patient','active'),('${south}',${patient},'patient','active');
    insert into public.conversations(id,company_id,patient_id,last_sequence) values
      ('${chat}','${north}',${patient},1),('${otherChat}','${south}',${patient},0);
    insert into private.image_company_rollout values ('${north}',true),('${south}',true);
    insert into public.messages(id,company_id,conversation_id,sender_id,sender_role,sequence,kind,body)
      values ('${message}','${north}','${chat}',${patient},'patient',1,'image',null);
    insert into private.attachment_catalog values ('${attachment}','${north}','${chat}','${message}',${patient},
      'image','ready',${photo.length},${photo.length},${digest},${digest},'image/png','q/${attachment}');
    insert into private.image_metadata values ('${attachment}',16,16,'original','ffmpeg-9.0.2-image-single-v1');
    insert into private.image_message_receipts values ('${message}','${attachment}');
    commit;`;
}
