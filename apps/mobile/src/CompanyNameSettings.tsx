import React,{useState} from 'react';
import {Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import type {OwnMembership} from '../../../packages/chat-client/src/membership-directory.ts';
import type {createMembershipHost} from './membership-host.ts';

type Props={
  host:Pick<ReturnType<typeof createMembershipHost>,'setTradeName'>;
  members:readonly OwnMembership[];
  busy:boolean;
};

export function CompanyNameSettings({host,members,busy}:Props){
  const [notice,setNotice]=useState('');
  const companies=members.filter(row=>row.role==='manager'&&row.state==='active');
  if(!companies.length)return null;
  return <View style={s.section}>
    <Text accessibilityRole="header" style={s.title}>Nome fantasia</Text>
    {companies.map(company=><Editor key={company.companyId+':'+company.name}
      company={company} busy={busy} save={async name=>{
        setNotice('');
        const ok=await host.setTradeName(company.companyId,name);
        setNotice(ok?'Nome atualizado.':'Não foi possível confirmar a alteração. Confira o nome em Minhas empresas.');
        return ok;
      }}/>)}
    {!!notice&&<Text accessibilityLiveRegion="polite" style={s.description}>{notice}</Text>}
  </View>;
}

function Editor({company,busy,save}:{company:OwnMembership;busy:boolean;save:(name:string)=>Promise<boolean>}){
  const [value,setValue]=useState<string|null>(null);
  const legal=company.legalName??company.name;
  const original=company.tradeName??'';
  return <View style={s.company}>
    <Text style={s.name}>{company.name}</Text>
    <Text style={s.description}>Razão social: {legal}</Text>
    {value===null?<Pressable accessibilityRole="button" accessibilityLabel={'Editar nome fantasia de '+legal}
        disabled={busy} onPress={()=>setValue(original)} style={s.action}>
      <Text style={s.link}>Editar nome fantasia</Text>
    </Pressable>:<>
      <TextInput accessibilityLabel={'Nome fantasia de '+legal} value={value} onChangeText={setValue}
        editable={!busy} maxLength={160} placeholder="Nome fantasia (opcional)" style={s.input}/>
      <Text style={s.description}>Este nome aparece na busca e nas conversas. Para voltar à razão social, apague o nome e salve.</Text>
      <View style={s.row}>
        <Pressable accessibilityRole="button" disabled={busy||value.trim()===original}
          style={[s.action,s.save,(busy||value.trim()===original)&&s.disabled]}
          onPress={async()=>{if(await save(value))setValue(null);}}>
          <Text style={s.white}>{busy?'Salvando…':'Salvar'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} style={s.action} onPress={()=>setValue(null)}>
          <Text style={s.link}>Cancelar</Text>
        </Pressable>
      </View>
    </>}
  </View>;
}

const s=StyleSheet.create({
  section:{paddingVertical:16,gap:12},company:{gap:6,alignItems:'stretch'},
  title:{fontSize:18,fontWeight:'700',color:'#173E35'},name:{fontSize:16,fontWeight:'600',color:'#173E35'},
  description:{fontSize:14,lineHeight:20,color:'#46655E'},row:{flexDirection:'row',gap:20,flexWrap:'wrap'},
  input:{borderWidth:1,borderColor:'#7A998E',borderRadius:12,paddingHorizontal:12,minHeight:48,fontSize:16,color:'#173E35',backgroundColor:'#FFF'},
  action:{alignSelf:'flex-start',minHeight:48,justifyContent:'center'},
  save:{backgroundColor:'#006B52',borderRadius:14,paddingHorizontal:22},disabled:{opacity:0.5},
  link:{fontSize:15,fontWeight:'600',color:'#006B52'},white:{fontSize:15,fontWeight:'600',color:'#FFF'},
});
