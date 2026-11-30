import React,{useState} from 'react';
import {View,Text,Switch} from 'react-native';
import {confirmationEnabled,saveConfirmation,type ConfirmationStore} from './return-confirmation.ts';

export function ReturnConfirmationSetting({store,user}:{store:ConfirmationStore;user:string}){
  const [enabled,setEnabled]=useState(()=>{try{return confirmationEnabled(store,user);}catch{return null;}});
  const [error,setError]=useState(false);
  function change(value:boolean){
    try{saveConfirmation(store,user,value);setEnabled(value);setError(false);}
    catch{setError(true);}
  }
  return <View style={{padding:16,gap:8}}>
    <Text style={{fontWeight:'600'}}>Conversa protegida</Text>
    <Text>Pedir confirmação ao voltar para o Connect neste dispositivo.</Text>
    <Switch accessibilityLabel="Conversa protegida" value={enabled??true} onValueChange={change}/>
    {(error||enabled===null)&&<Text accessibilityRole="alert">Não foi possível acessar a preferência.</Text>}
  </View>;
}
