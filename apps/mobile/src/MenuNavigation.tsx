import React from 'react';
import {Image,Platform,Pressable,StyleSheet,Text,useWindowDimensions,View} from 'react-native';
import {ConnectIcon,type ConnectIconName} from './ConnectIcon.tsx';

export const menuColors={
  canvas:'#FCFBF8',paper:'#FFFFFF',ink:'#192824',muted:'#50625C',line:'#D9E0DC',
  forest:'#13382E',railText:'#E6F0EA',accent:'#175E45',tint:'#E6F1E5',amber:'#81531C',
};
export function useWideMenu(){const {width}=useWindowDimensions();return Platform.OS==='web'&&width>=900;}

export function MenuBrand(){
  return <View style={s.brand}><Image source={require('../assets/resicheck-icon-round.png')} accessible={false} style={s.mark}/>
    <Text style={s.brandName}>ResiCheck <Text style={{fontWeight:'400'}}>Connect</Text></Text></View>;
}
export function MenuBack({label,onPress,inverse=false}:{label:string;onPress:()=>void;inverse?:boolean}){
  const color=inverse?menuColors.railText:menuColors.accent;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({pressed})=>[s.back,pressed&&{opacity:.72}]}>
    <ConnectIcon name="back" size={18} color={color}/><Text style={[s.backText,{color}]}>{label}</Text>
  </Pressable>;
}
export function MenuDestination({label,icon,selected,onPress,rail=false}:{label:string;icon:ConnectIconName;selected:boolean;onPress:()=>void;rail?:boolean}){
 const color=rail?(selected?'#122F24':menuColors.railText):(selected?menuColors.accent:menuColors.muted);
 return <Pressable accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected}} onPress={onPress}
   style={({pressed})=>[s.tab,rail?s.railTab:s.lineTab,selected&&(rail?s.railSelected:s.underline),pressed&&{opacity:.76}]}>
   <ConnectIcon name={icon} color={color} size={18}/><Text style={[s.tabText,{color,fontWeight:selected?'700':'500'}]}>{label}</Text>
 </Pressable>;
}
const s=StyleSheet.create({
 brand:{flexDirection:'row',alignItems:'center',gap:9},mark:{width:32,height:32},brandName:{flexShrink:1,color:menuColors.railText,fontSize:18,letterSpacing:-.6,fontWeight:'700'},
 back:{minHeight:44,alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:4},backText:{fontSize:14,fontWeight:'600',flexShrink:1},
 tab:{minHeight:46,flexDirection:'row',alignItems:'center',gap:7},tabText:{fontSize:15,lineHeight:21,flexShrink:1},
 railTab:{paddingHorizontal:12,paddingVertical:9,borderRadius:7},railSelected:{backgroundColor:'#D8EDCF'},
 lineTab:{paddingHorizontal:8,paddingVertical:8,borderBottomWidth:3,borderBottomColor:'transparent'},underline:{borderBottomColor:menuColors.accent},
});
