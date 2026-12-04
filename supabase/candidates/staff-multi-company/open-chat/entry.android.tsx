import React from 'react';
import {registerRootComponent} from 'expo';
import {AndroidExperiencePreview} from '../../../../apps/mobile/previews/AndroidExperienceEntry.tsx';
import {createConnectedMembershipManagementRoot} from '../../../../apps/mobile/previews/connected-membership-management.android.tsx';
import {prepare} from './fixture.android';
const offline=()=>{throw Error('Unexpected network request');};
const Root=createConnectedMembershipManagementRoot({schemaVersion:1,projectRef:'ibdlvlwdzmsrbqadrudb',projectUrl:'https://ibdlvlwdzmsrbqadrudb.supabase.co',publishableKey:'sb_publishable_offline'},offline,'basic-manual');
function App(){
 const [ready,setReady]=React.useState(false);
 React.useEffect(()=>{void prepare().then(()=>setReady(true)).catch(e=>console.error(e.message));},[]);
 return ready?<AndroidExperiencePreview.Provider value="directory-v1"><Root/></AndroidExperiencePreview.Provider>:null;
}
registerRootComponent(App);
