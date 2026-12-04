// Bundles the UI driver for the internal debug shell only.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'../../../..');
const invite = process.argv[2] === '--staff-invite';
const entryDir = invite ? path.resolve(__dirname, '../invite/android') : __dirname;
const out = path.join(root, 'output', invite ? 'staff-invite-native' : 'staff-revoke-native');
const modules=fs.realpathSync(path.join(root,'apps/mobile/node_modules'));
const expo=createRequire(path.join(modules,'expo/bin/cli'));
const {getDefaultConfig}=expo('expo/metro-config'), metro=expo('@expo/metro/metro');
expo(path.join(path.dirname(expo.resolve('@expo/metro-config')),'serializer/sourceMap.js')).patchMetroSourceMapStringForPackedMaps();
const config=getDefaultConfig(path.dirname(modules));
config.maxWorkers=2;
config.watchFolders=[entryDir,path.join(root,'packages'),path.join(root,'apps/mobile'),modules,fs.realpathSync(path.join(root,'packages/text/node_modules'))];
config.resolver.nodeModulesPaths=[modules,fs.realpathSync(path.join(root,'packages/text/node_modules'))];
const defaults=config.serializer.getPolyfills, resolve=config.resolver.resolveRequest;
config.serializer.getPolyfills=ctx=>[...new Set([...defaults(ctx),expo.resolve('expo/virtual/streams.js')])];
config.resolver.resolveRequest=(ctx,name,platform)=>{
 if(!invite && name==='../src/connected-company-registry.ts'&&ctx.originModulePath.endsWith('connected-membership-management.android.tsx'))
  return {type:'sourceFile',filePath:path.join(__dirname,'fixture.android.ts')};
 return resolve?resolve(ctx,name,platform):ctx.resolveRequest(ctx,name,platform);
};
fs.mkdirSync(out,{recursive:true});
metro.runBuild(config,{entry:path.join(entryDir,invite ? 'entry.android.jsx' : 'entry.android.tsx'),platform:'android',dev:false,minify:false,out:path.join(out,'index.android.js')})
 .catch(e=>{console.error(e);process.exitCode=1;});
