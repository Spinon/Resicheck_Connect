import React,{useSyncExternalStore} from 'react';
import {Pressable,Text,View} from 'react-native';
import {File,Paths} from 'expo-file-system';
import {createReturnPrompt,type ConfirmationStore} from './return-confirmation.ts';

export const returnSettings:ConfirmationStore={
  read(key){const file=new File(Paths.document,key);return file.exists?file.textSync():null;},
  write(key,value){new File(Paths.document,key).write(value);},
};
export function ReturnConfirmation({prompt,user,children}:{prompt:ReturnType<typeof createReturnPrompt>;user?:string;children:React.ReactNode}){
  const locked=useSyncExternalStore(prompt.subscribe,prompt.snapshot,prompt.snapshot);
  if(!locked||locked!==user)return <>{children}</>;
  return <View style={{flex:1,alignItems:'center',justifyContent:'center',gap:16}}>
    <Text accessibilityRole="header">Sua conversa está protegida</Text>
    <Pressable accessibilityRole="button" onPress={()=>prompt.confirm(locked)} style={{padding:16}}><Text>Continuar</Text></Pressable>
  </View>;
}
