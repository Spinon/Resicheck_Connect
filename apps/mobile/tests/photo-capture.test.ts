import test from 'node:test';
import assert from 'node:assert/strict';
import {captureAndroidPhoto,type CameraModule} from '../src/android-photo-capture.ts';
import {createImageReview,type ImageReviewPort} from '../src/image-review.ts';

const cache='file:///app/cache/';
const uri=cache+'ImagePicker/ab12-ef34.jpg';
const photo={uri:'owned:photo',name:'Foto.jpg',mime:'image/jpeg' as const,bytes:16};
const fail=()=>assert.fail('Unexpected operation');

function camera(launchCameraAsync:CameraModule['launchCameraAsync']):CameraModule {
  return {requestCameraPermissionsAsync:async()=>({granted:true}),launchCameraAsync};
}
test('APP-278 permission and dismissal never select another source',async()=>{
  const denied={...camera(fail),requestCameraPermissionsAsync:async()=>({granted:false})};
  await assert.rejects(captureAndroidPhoto(denied,()=>true,cache,fail,fail),/Camera unavailable/);
  const cancel=camera(async options=>{
    assert.deepEqual(options,{mediaTypes:['images'],quality:1,allowsEditing:false,exif:false,base64:false});
    return {canceled:true};
  });
  assert.equal(await captureAndroidPhoto(cancel,()=>true,cache,fail,fail),null);
  await assert.rejects(captureAndroidPhoto(camera(async()=>({canceled:false,assets:[{uri:'content://gallery/item'}]})),()=>true,cache,fail,fail),/Unexpected photo/);
});

test('APP-278 cleans only its private capture on success, error or change of conversation',async()=>{
  for(const scenario of ['success','error','retired']){
    const removed:string[]=[];
    let current=true;
    const take=camera(async()=>{current=scenario!=='retired';return {canceled:false,assets:[{uri}]};});
    const result=captureAndroidPhoto(take,()=>current,cache,async(path,name)=>{
      assert.equal(current,true);
      assert.equal(path,uri);
      assert.equal(name,photo.name);
      if(scenario==='error')throw Error('Import failed');
      return photo;
    },path=>removed.push(path));
    if(scenario==='error')await assert.rejects(result,/Import failed/);
    else assert.equal(await result,scenario==='success'?photo:null);
    assert.deepEqual(removed,[uri]);
  }
});

test('APP-278 camera uses the same local review and explicit dismissal without reading upload bytes',async()=>{
  const released:string[]=[];
  const port:ImageReviewPort={
    pick:fail,prepare:async source=>({...source,mode:'original',profile:null,width:12,height:8}),
    owns:path=>path===photo.uri,read:fail,release:path=>released.push(path),dispose:()=>{},
  };
  const scope={current:()=>true,subscribe:()=>()=>{}};
  const basic=createImageReview(scope,port);
  assert.equal(basic.canCapture,false);
  assert.equal(await basic.select('camera'),false);
  basic.dispose();
  const review=createImageReview(scope,{...port,capture:async()=>photo});
  assert.equal(await review.select('camera'),true);
  assert.equal(review.snapshot().preview?.uri,photo.uri);
  assert.equal(review.discard(),true);
  assert.deepEqual(released,[photo.uri]);
  review.dispose();
});
