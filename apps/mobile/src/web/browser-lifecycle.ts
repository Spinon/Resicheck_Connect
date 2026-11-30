type BrowserEvents={addEventListener:(name:string,fn:()=>void)=>void;removeEventListener:(name:string,fn:()=>void)=>void};
export function bindBrowserLifecycle(deps:{
 document:BrowserEvents&{visibilityState:string;hasFocus:()=>boolean};window:BrowserEvents;
 app:{suspend:()=>void;resume:()=>void;dispose:()=>unknown};cover:(covered:boolean)=>void;
 requireConfirmation:()=>boolean;
}){
 let closed=false,covered=false,needsTap=false;
 function hide(){
   if(closed||covered)return;
   needsTap=deps.requireConfirmation();
   covered=true;
   deps.cover(true);
   deps.app.suspend();
 }
 function resume(){
   if(closed||!covered||deps.document.visibilityState!=='visible'||!deps.document.hasFocus())return false;
   covered=false;
   deps.app.resume();
   deps.cover(false);
   return true;
 }
 function focus(){if(!needsTap)resume();}
 function visibility(){if(deps.document.visibilityState==='visible')focus();else hide();}
 function dispose(){
   if(closed)return;
   closed=true;deps.cover(true);
   deps.document.removeEventListener('visibilitychange',visibility);
   deps.window.removeEventListener('pagehide',dispose);
   deps.window.removeEventListener('blur',hide);
   deps.window.removeEventListener('focus',focus);
   void deps.app.dispose();
 }
 deps.document.addEventListener('visibilitychange',visibility);
 deps.window.addEventListener('pagehide',dispose);
 deps.window.addEventListener('blur',hide);
 deps.window.addEventListener('focus',focus);
 if(deps.document.visibilityState!=='visible'||!deps.document.hasFocus())hide();
 return Object.freeze({resume,dispose,isClosed:()=>closed,isCovered:()=>covered});
}
