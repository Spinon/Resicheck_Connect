import React, {useState, useSyncExternalStore} from 'react';
import {Pressable, Text, TextInput, View} from 'react-native';

type Challenge = {snapshot:()=>boolean; subscribe:(listener:()=>void)=>()=>void};
const idle = () => false;
const unsubscribe = () => () => {};
export function useFactorChallenge(challenge?:Challenge) {
  return useSyncExternalStore(challenge?.subscribe ?? unsubscribe, challenge?.snapshot ?? idle, idle);
}

export function MembershipFactorView({busy, confirm, cancel}:{
  busy:boolean; confirm:(code:string)=>void; cancel:()=>void;
}) {
  const [code,setCode] = useState('');
  const ready = /^[0-9]{6}$/.test(code) && !busy;
  const submit = () => { if (ready) { setCode(''); confirm(code); } };
  return <View style={{padding:24,gap:16,maxWidth:460,width:'100%',alignSelf:'center'}}>
    <Text accessibilityRole="header" style={{fontSize:22,fontWeight:'600'}}>Verificação em duas etapas</Text>
    <Text>Digite o código de seis dígitos do seu autenticador.</Text>
    <TextInput accessibilityLabel="Código do autenticador" keyboardType="number-pad" autoComplete="one-time-code"
      maxLength={6} value={code} editable={!busy} onChangeText={setCode} onSubmitEditing={submit}
      style={{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:12}}/>
    <Pressable accessibilityRole="button" accessibilityState={{disabled:!ready}} disabled={!ready}
      onPress={submit} style={{minHeight:48,justifyContent:'center'}}><Text>Confirmar código</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={cancel} style={{minHeight:48,justifyContent:'center'}}>
      <Text>Voltar ao login</Text>
    </Pressable>
  </View>;
}
