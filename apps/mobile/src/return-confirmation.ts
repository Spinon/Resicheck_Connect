export type ConfirmationStore = {read:(key:string)=>string|null; write:(key:string,value:string)=>void};
function key(user:string){
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user))throw Error('Conta indisponível');
  return 'connect-return-confirmation-v1-'+user.toLowerCase();
}
export function confirmationEnabled(store:ConfirmationStore,user?:string){
  if(!user)return false;
  const value=store.read(key(user));
  if(value===null||value==='off')return false;
  if(value==='on')return true;
  throw Error('Preferência indisponível');
}
export function requireConfirmation(store:ConfirmationStore,user?:string){
  try{return confirmationEnabled(store,user);}catch{return true;}
}
export function saveConfirmation(store:ConfirmationStore,user:string,enabled:boolean){
  store.write(key(user),enabled?'on':'off');
}

export function createReturnPrompt(store:ConfirmationStore){
  let locked:string|null=null;
  const listeners=new Set<()=>void>();
  function set(user:string|null){
    if(locked===user)return;
    locked=user;
    for(const notify of listeners)notify();
  }
  return {
    snapshot:()=>locked,
    subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};},
    leave(user?:string){set(user&&requireConfirmation(store,user)?user:null);},
    confirm(user:string|null){if(user===locked)set(null);},
  };
}
