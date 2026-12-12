import type {LocalImageSource} from './local-image.ts';

// Optional capability of the Android image picker in the QA composition.
// Only the user action requests access. Never ask for library or microphone access.
export type CameraModule={
  requestCameraPermissionsAsync:()=>Promise<{granted:boolean}>;
  launchCameraAsync:(options:{mediaTypes:['images'];quality:1;allowsEditing:false;exif:false;base64:false})=>
    Promise<{canceled:boolean;assets?:readonly {uri:string}[]|null}>;
};
export async function captureAndroidPhoto(
  camera:CameraModule, current:()=>boolean, cache:string,
  importFile:(uri:string,name:string)=>Promise<LocalImageSource>,
  discardTemporary:(uri:string)=>void,
){
  if(!current())return null;
  const permission=await camera.requestCameraPermissionsAsync();
  if(!current())return null;
  if(!permission.granted)throw Error('Camera unavailable');
  const response=await camera.launchCameraAsync({mediaTypes:['images'],quality:1,allowsEditing:false,exif:false,base64:false});
  if(response.canceled)return null;
  if(response.assets?.length!==1)throw Error('Unexpected photo');
  const uri=response.assets[0].uri;
  // Only touch this capture's private output, never a provider or gallery original.
  const prefix=cache.replace(/\/$/,'')+'/ImagePicker/';
  if(!uri.startsWith(prefix)||!/^[0-9a-f-]+\.jpe?g$/i.test(uri.slice(prefix.length)))throw Error('Unexpected photo');
  try{return current()?await importFile(uri,'Foto.jpg'):null;}
  finally{discardTemporary(uri);}
}
