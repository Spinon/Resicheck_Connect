// Local camera session. No capture survives a hidden page or a retired conversation.
export function startPhotoCapture(current:()=>boolean) {
  const dialog=document.createElement('dialog');
  const video=document.createElement('video');
  const status=document.createElement('p');
  const shutter=document.createElement('button');
  const cancel=document.createElement('button');
  const title=document.createElement('h2');
  const actions=document.createElement('div');
  let active=true, stream:MediaStream|undefined;
  let resolve:(photo:File|null)=>void,reject:(reason:Error)=>void;
  const result=new Promise<File|null>((ok,fail)=>{resolve=ok;reject=fail;});
  function finish(file:File|null,failed=false){
    if(!active)return;
    active=false;
    window.removeEventListener('pagehide',close);
    document.removeEventListener('visibilitychange',visibility);
    stream?.getTracks().forEach(track=>track.stop());
    video.srcObject=null;
    dialog.remove();
    if(failed)reject(Error('Camera unavailable'));
    else resolve(file);
  }
  function close(){finish(null);}
  function visibility(){if(document.hidden)close();}
  const valid=()=>active&&current()&&!document.hidden;
  async function begin(){
    try{
      if(!valid())return close();
      dialog.setAttribute('aria-label','Câmera');
      Object.assign(dialog.style,{border:'none',borderRadius:'18px',width:'min(90vw, 500px)',
        boxSizing:'border-box',padding:'20px',fontFamily:'system-ui',color:'#12372d'});
      title.textContent='Tirar foto';
      title.style.margin='0 0 16px';
      status.setAttribute('role','status');
      status.textContent='Aguardando a câmera…';
      video.muted=true;
      video.playsInline=true;
      video.style.cssText='width:100%;max-height:50vh;background:#12372d;border-radius:12px';
      actions.style.cssText='display:flex;justify-content:flex-end;gap:12px;flex-wrap:wrap';
      shutter.textContent='Tirar foto';
      shutter.disabled=true;
      cancel.textContent='Cancelar';
      for(const button of [cancel,shutter]){
        button.type='button';
        button.style.cssText='border:none;min-height:46px;padding:0 18px;border-radius:24px;font:600 16px system-ui;cursor:pointer;color:#00674f;background:#eff7f4';
      }
      shutter.style.background='#00674f';
      shutter.style.color='white';
      actions.append(cancel,shutter);
      dialog.append(title,video,status,actions);
      dialog.oncancel=close;
      cancel.onclick=close;
      window.addEventListener('pagehide',close);
      document.addEventListener('visibilitychange',visibility);
      document.body.append(dialog);
      dialog.showModal();
      cancel.focus();
      const camera=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      if(!valid()){camera.getTracks().forEach(track=>track.stop());return close();}
      stream=camera;
      camera.getVideoTracks().forEach(track=>{track.onended=()=>finish(null,true);});
      video.srcObject=camera;
      await video.play();
      if(!valid())return close();
      status.textContent='Confira a foto antes de enviar.';
      shutter.disabled=false;
      shutter.onclick=()=>{
        if(!valid())return close();
        shutter.disabled=true;
        const canvas=document.createElement('canvas');
        try{
          canvas.width=video.videoWidth;canvas.height=video.videoHeight;
          const ctx=canvas.getContext('2d');
          if(!ctx||!canvas.width||!canvas.height)throw Error();
          ctx.drawImage(video,0,0);
          canvas.toBlob(blob=>{
            if(!valid())return close();
            if(!blob)return finish(null,true);
            finish(new File([blob],'Foto.jpg',{type:blob.type}));
          },'image/jpeg',0.93);
        }catch{finish(null,true);}
        finally{canvas.width=canvas.height=0;}
      };
    }catch{finish(null,true);}
  }
  void begin();
  return {result,close};
}
