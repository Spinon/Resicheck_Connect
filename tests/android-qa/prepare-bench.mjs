// Prepares a bench APK in a disposable copy, to test the app against the local
// servers. The changes below must never reach the product: fake public
// configuration and Firebase, traffic sent to http://10.0.2.2:56333, no TLS.
// Usage: prepare-bench.mjs COPY source | COPY native. See README.md.
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,realpathSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const checkout=realpathSync(fileURLToPath(new URL('../../',import.meta.url))),root=realpathSync(process.argv[2]??''),step=process.argv[3];
assert(root!==checkout&&root.startsWith(realpathSync(tmpdir())+path.sep),'Use a disposable copy inside the temporary folder');
const at=(...p)=>path.join(root,...p),candidate='apps/mobile/candidates/messaging39';
function edit(file,from,to){const text=readFileSync(file,'utf8');assert.equal(text.split(from).length,2,'Text changed: '+from);writeFileSync(file,text.replace(from,()=>to));}
if(step==='source'){
  const origin='https://ibdlvlwdzmsrbqadrudb.supabase.co';
  mkdirSync(at('output/messaging39-candidate'),{recursive:true});
  writeFileSync(at('output/messaging39-candidate/owner.json'),JSON.stringify({purpose:'messaging39-candidate-clone',mainCheckout:checkout,managedCandidateBase:realpathSync(tmpdir())}));
  writeFileSync(at(candidate,'connect-public-config.INPUT.json'),JSON.stringify({schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',projectUrl:origin,publishableKey:'sb_publishable_'+randomBytes(16).toString('hex')}));
  const firebase=JSON.stringify({project_info:{project_id:'resicheck-connect',project_number:'100000000001'},client:[{client_info:{mobilesdk_app_id:'1:100000000001:android:abcdef0123456789',android_client_info:{package_name:'com.resicheck.connect.pendingonlinephone'}},api_key:[{current_key:'BenchOnly-not-a-key'}]}]});
  writeFileSync(at('output/messaging39-candidate/bench-firebase.json'),firebase);
  const plan=at(candidate,'release-plan.PREPARED.json');
  edit(plan,JSON.parse(readFileSync(plan,'utf8')).android.firebaseConfigSha256,createHash('sha256').update(firebase).digest('hex'));
  // The app refuses an answer whose address is not the one it asked for.
  edit(at(candidate,'entry.android.tsx.template'),'const Root=',`const O='${origin}';const benchFetch=((u:any,i:any)=>{const hit=typeof u==='string'&&u.startsWith(O);return fetch(hit?'http://10.0.2.2:56333'+u.slice(O.length):u,i).then(r=>{if(hit)Object.defineProperty(r,'url',{value:u});return r;});}) as typeof fetch;\nconst Root=`);
  edit(at(candidate,'prepare-android.mjs'),'withPush(fetch)','withPush(benchFetch)');
}else if(step==='native'){
  edit(at('apps/mobile/android/messaging39-generated/AndroidManifest.xml'),'usesCleartextTraffic="false"','usesCleartextTraffic="true"');
  edit(at('apps/mobile/candidates/connected-basic-text/res/xml/connect_basic_text_network.xml'),'cleartextTrafficPermitted="false"','cleartextTrafficPermitted="true"');
}else throw Error('Choose source or native');
