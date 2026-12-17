import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export async function preparePush(mobile, generated, plan, config) {
  // Only the public Android client configuration is accepted. Sender credentials
  // belong to the server and must never be a build input.
  const raw = await fs.readFile(process.env.CONNECT_ANDROID_FIREBASE_CLIENT);
  assert.equal(createHash('sha256').update(raw).digest('hex'), plan.android.firebaseConfigSha256);
  const {project_info: project,client} = JSON.parse(raw);
  assert.equal(project.project_id,'resicheck-connect');
  assert.equal(client.length,1);
  const [{client_info: info,api_key: keys}] = client;
  assert.equal(info.android_client_info.package_name,plan.android.package);
  assert.match(project.project_number,/^\d+$/);
  assert.ok(info.mobilesdk_app_id.startsWith('1:'+project.project_number+':android:'));
  assert.equal(keys.length,1);
  const resources = {google_app_id:info.mobilesdk_app_id, gcm_defaultSenderId:project.project_number,
    project_id:project.project_id, google_api_key:keys[0].current_key};
  const values = path.join(generated,'res/values');
  await fs.mkdir(values,{recursive:true});
  let xml = '<resources>\n';
  for (const [name,value] of Object.entries(resources)) {
    if (!/^[A-Za-z0-9:_-]+$/.test(value)) throw new Error('Invalid Android configuration');
    xml+='  <string name="'+name+'" translatable="false">'+value+'</string>\n';
  }
  await fs.writeFile(path.join(values,'connect_fcm.xml'),xml+'</resources>\n');
  const java = path.join(generated,'native');
  await fs.mkdir(java,{recursive:true});
  for (const name of await fs.readdir(path.join(mobile,'native/privacy'))) {
    assert.match(name,/^\w+\.kt$/);
    let s = await fs.readFile(path.join(mobile,'native/privacy',name),'utf8');
    if(name==='ConnectPrivacyPackage.kt') {
      const point = 'listOf(ConnectPrivacyModule(context), ConnectSecureSessionModule(context),';
      assert.equal(s.split(point).length,2);
      s = s.replace(point,'com.resicheck.connect.notifications.PushModule.modules(context) + listOf(ConnectPrivacyModule(context),');
    }
    await fs.writeFile(path.join(java,name),s);
  }
  await fs.writeFile(path.join(java,'PushConfig.kt'),'package com.resicheck.connect.notifications\ninternal object PushConfig { const val PUBLIC_KEY = "' + config.publishableKey + '" }\n');
}
