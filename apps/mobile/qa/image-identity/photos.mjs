// Synthetic photos only. Each one is a unique colour with noise, so its pixels name it.
import {deflateSync,crc32} from 'node:zlib';
import {writeFileSync,mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const PHOTOS=64;
export const colourOf=n=>[30+(n%4)*60,30+(Math.floor(n/4)%4)*60,30+Math.floor(n/16)*60];
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n>>>0);return b;};
const chunk=(t,b)=>{const d=Buffer.concat([Buffer.from(t),b]);return Buffer.concat([u32(b.length),d,u32(crc32(d))]);};
export function png(n){
 // Mixed shapes: below and above the 256 px thumbnail edge, portrait and landscape.
 const [w,h]=[[640,480],[480,640],[512,512],[200,160]][(n+Math.floor(n/4))%4],base=colourOf(n);let seed=n+1;
 const random=()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
 const cell=4,cols=Math.ceil(w/cell),noise=Array.from({length:cols*Math.ceil(h/cell)*3},()=>Math.round(random()*28-14)),raw=Buffer.alloc((w*3+1)*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++)raw[y*(w*3+1)+1+x*3+c]=base[c]+noise[(Math.floor(y/cell)*cols+Math.floor(x/cell))*3+c];
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',Buffer.concat([u32(w),u32(h),Buffer.from([8,2,0,0,0])])),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href){
 const [,,module,folder]=process.argv,all=Array.from({length:PHOTOS},(_,n)=>png(n));
 writeFileSync(module,'export const photos='+JSON.stringify(all.map((b,n)=>({colour:colourOf(n),base64:b.toString('base64')})))+' as const;\n');
 if(folder){mkdirSync(folder,{recursive:true});all.forEach((b,n)=>writeFileSync(folder+'/foto-'+String(n).padStart(2,'0')+'.png',b));}
}
