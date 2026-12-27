// Adapts a freshly generated Expo Android project. Run after `npm run prebuild:android`.
import {cpSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const here=fileURLToPath(new URL('.',import.meta.url)),mobile=here+'../../',app=mobile+'android/app/',java=app+'src/main/java/com/resicheck/connect/demo/';
function edit(file,changes){let text=readFileSync(file,'utf8');for(const [from,to] of changes){if(text.split(from).length!==2)throw Error('Expected one match in '+file+': '+from);text=text.replace(from,()=>to);}writeFileSync(file,text);}
for(const folder of [mobile+'native/privacy/',here+'native/'])for(const name of readdirSync(folder))cpSync(folder+name,java+name);
edit(java+'PrivacyApplication.kt',[['add(ConnectPrivacyPackage())','add(ConnectPrivacyPackage()); add(ImageIdentityQaPackage())']]);
edit(app+'src/main/AndroidManifest.xml',[['android:name=".MainApplication"','android:name=".PrivacyApplication"']]);
const gradle=readFileSync(app+'build.gradle','utf8'),entry=/entryFile = file\(.*\)/;
if(!entry.test(gradle))throw Error('Expo entryFile setting missing');
writeFileSync(app+'build.gradle',gradle.replace(entry,'entryFile = file("../../qa/image-identity/index.ts")'));
