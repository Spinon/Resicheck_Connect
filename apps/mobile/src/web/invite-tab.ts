import type {MembershipInviteBinding} from '../membership-invite-binding.ts';

// The original tab keeps its verified lease. Only an invitation explicitly
// selected by the user may move, encrypted to a one-use, tab-local key.
const lifetime=90_000;
const algorithm={name:'RSA-OAEP',hash:'SHA-256'};
const cipher={name:algorithm.name};
const channelName='connect.invite.review.v1';
type TabView=Readonly<{step:'idle'|'offer'|'sent'|'waiting'|'received'|'failed';label?:string}>;
type Host=Pick<MembershipInviteBinding,'snapshot'|'subscribe'|'openUrl'|'clear'>;
type Options={host:Host;initial:string|null;lease:()=>object|null;subscribe:(fn:()=>void)=>()=>void;
  now?:()=>number;connect?:()=>BroadcastChannel};
export function createInviteTab({host,initial,lease,subscribe,now=Date.now,connect}:Options){
  let channel:BroadcastChannel;
  try{
    if(!globalThis.crypto?.subtle)return null;
    channel=connect?.()??new BroadcastChannel(channelName);
  }catch{return null;}
  let view:TabView={step:'idle'},closed=false,epoch=0,expires=0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let lastStage=host.snapshot().stage;
  let from=initial,owner:object|null=null,key:CryptoKey|null=null,packet:ArrayBuffer|null=null;
  initial=null;
  const listeners=new Set<()=>void>();
  const publish=(step:TabView['step'],label?:string)=>{
    view=Object.freeze({step,label});for(const f of listeners)f();
  };
  function clear(step:TabView['step']='idle'){
    epoch++;clearTimeout(timer);owner=null;key=null;packet=null;expires=0;
    if(!closed)publish(step);
  }
  function expire(at:number){
    expires=at;clearTimeout(timer);timer=setTimeout(()=>clear(),Math.max(0,at-now()));
  }
  const waiting=()=>!!from&&!lease()&&host.snapshot().stage==='waiting-login';
  const active=()=>!closed&&expires>now()&&!!owner&&lease()===owner;
  function check(){
    if(closed)return;
    const previous=lastStage;
    lastStage=host.snapshot().stage;
    if(from&&!waiting()){from=null;clear();}
    if(view.step==='sent'&&lease())clear();
    // Suspension hides the dialog, but explicitly leaving it cancels the offer.
    if(owner&&(!active()||!['idle','paused','entry'].includes(lastStage)||
       (lastStage==='idle'&&previous==='entry')))clear();
  }
  const stops=[subscribe(check),host.subscribe(check)];
  check();
  async function fingerprint(bytes:ArrayBuffer){
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash,0,4),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
  }
  async function receive(){
    if(closed||!lease()||host.snapshot().stage!=='entry'||owner)return;
    clear();owner=lease();expire(now()+lifetime);const run=epoch;
    try{
      const pair=await crypto.subtle.generateKey({...algorithm,modulusLength:3072,
        publicExponent:new Uint8Array([1,0,1])},false,['encrypt','decrypt']);
      const bytes=await crypto.subtle.exportKey('spki',pair.publicKey);
      const label=await fingerprint(bytes);
      if(run!==epoch||!active())return;
      key=pair.privateKey;
      channel.postMessage({type:'offer',bytes,expires});
      publish('waiting',label);
    }catch{if(run===epoch)clear('failed');}
  }
  channel.onmessage=async({data})=>{
    if(closed||!data||!(data.bytes instanceof ArrayBuffer))return;
    if(data.type==='offer'&&waiting()&&data.bytes.byteLength<=512&&
       Number.isSafeInteger(data.expires)&&data.expires>now()&&data.expires<=now()+lifetime){
      clear();expire(data.expires);const run=epoch;
      try{
        const pub=await crypto.subtle.importKey('spki',data.bytes,algorithm,false,['encrypt']);
        if((pub.algorithm as RsaKeyAlgorithm).modulusLength!==3072)return;
        const label=await fingerprint(data.bytes);
        if(epoch!==run||!waiting()||now()>=expires)return;
        key=pub;publish('offer',label);
      }catch{if(run===epoch)clear();}
    }else if(data.type==='invite'&&view.step==='waiting'&&active()&&
             data.label===view.label&&data.bytes.byteLength===384){
      packet=data.bytes;publish('received',view.label);
    }
  };
  async function send(confirmed:TabView){
    if(view!==confirmed||!waiting()||view.step!=='offer'||!key||closed||expires<=now())return;
    const run=epoch,label=view.label,bytes=new TextEncoder().encode(from!);
    const destination=key;key=null;
    try{
      const encrypted=await crypto.subtle.encrypt(cipher,destination,bytes);
      if(epoch!==run||!waiting()||now()>=expires)return;
      channel.postMessage({type:'invite',label,bytes:encrypted});
      from=null;host.clear();clear('sent');
    }catch{if(run===epoch)clear('failed');}
    finally{bytes.fill(0);}
  }
  async function review(){
    if(!active()||view.step!=='received'||!packet||!key)return;
    const run=epoch,secret=key;key=null;
    try{
      const bytes=new Uint8Array(await crypto.subtle.decrypt(cipher,secret,packet));
      try{
        if(epoch!==run)return;
        if(!active()||!['entry','idle'].includes(host.snapshot().stage)){clear();return;}
        clear();host.openUrl(new TextDecoder().decode(bytes));
      }finally{bytes.fill(0);}
    }catch{if(run===epoch)clear('failed');}
  }
  return {snapshot:()=>view,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},
    receive,send,review,cancel:()=>clear(),dispose:()=>{
      closed=true;from=null;clear();channel.close();for(const stop of stops)stop();listeners.clear();
    }};
}
