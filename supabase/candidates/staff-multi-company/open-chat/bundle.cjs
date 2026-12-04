const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const invite=process.argv.includes('--invite');
const root=path.resolve(__dirname,'../../../..'),out=path.join(root,invite?'output/staff-invite-web':'output/staff-revoke-web');
const modules=fs.realpathSync(path.join(root,'apps/mobile/node_modules'));
const expo=createRequire(path.join(modules,'expo/bin/cli'));
const {getDefaultConfig}=expo('expo/metro-config'),metro=expo('@expo/metro/metro');
expo(path.join(path.dirname(expo.resolve('@expo/metro-config')),'serializer/sourceMap.js')).patchMetroSourceMapStringForPackedMaps();
const config=getDefaultConfig(path.dirname(modules));
config.maxWorkers=2;
config.watchFolders=[path.dirname(__dirname),path.join(root,'packages'),path.join(root,'apps/mobile'),modules,fs.realpathSync(path.join(root,'packages/text/node_modules'))];
config.resolver.nodeModulesPaths=[modules,fs.realpathSync(path.join(root,'packages/text/node_modules'))];
if(!config.resolver.platforms.includes('web'))config.resolver.platforms.push('web');
config.resolver.resolveRequest=(ctx,name,platform)=>ctx.resolveRequest({...ctx,preferNativePlatform:false},name==='react-native'?'react-native-web':name,platform);
fs.mkdirSync(out,{recursive:true});
metro.runBuild(config,{entry:path.join(__dirname,invite?'../invite/entry.web.tsx':'entry.web.tsx'),platform:'web',dev:false,minify:false,out:path.join(out,'bundle.js')})
 .then(()=>fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><meta charset="utf-8"><style>html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}</style><div id="root"></div><script src="/bundle.js"></script>'))
 .catch(e=>{console.error(e);process.exitCode=1;});
