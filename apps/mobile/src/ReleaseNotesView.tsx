import React from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {ConnectedAppBar} from './ConnectedSettingsView.tsx';
import {ConnectIcon} from './ConnectIcon.tsx';
import {releaseNotes} from './release-notes.generated.ts';

export function ReleaseNotesView() {
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
    {releaseNotes.map(release => <View key={release.version} style={styles.release}>
      <Text accessibilityRole="header" style={styles.version}>Versão {release.version}</Text>
      {release.changes.map(change => <View key={change.title} style={styles.row}>
        <View style={styles.mark} accessible={false}>
          <ConnectIcon name="check" size={18} color="#00634C"/>
        </View>
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={styles.title}>{change.title}</Text>
          <Text selectable style={styles.text}>{change.description}</Text>
        </View>
      </View>)}
      <Text style={styles.availability}>{release.availability}</Text>
    </View>)}
  </ScrollView>;
}

export function ReleaseNotesScreen({onBack}: {onBack: () => void}) {
  return <View style={styles.page}>
    <ConnectedAppBar title="O que mudou" onBack={onBack}/>
    <ReleaseNotesView/>
  </View>;
}

const styles = StyleSheet.create({
  page: {flex:1, minHeight:0, backgroundColor:'white'},
  scroll: {flex:1, backgroundColor:'white'},
  body: {paddingHorizontal:20, paddingVertical:24, gap:36, alignSelf:'center', width:'100%', maxWidth:760},
  release: {gap:22},
  version: {alignSelf:'flex-start', color:'#08513E', backgroundColor:'#DDF6EE', borderRadius:14,
    paddingHorizontal:14, paddingVertical:6, fontSize:16, lineHeight:22, fontWeight:'700'},
  row: {flexDirection:'row', alignItems:'flex-start', gap:12},
  mark: {alignItems:'center', justifyContent:'center', width:26, height:26, borderRadius:13, backgroundColor:'#EAF7F1'},
  copy: {flex:1, minWidth:0, gap:5},
  title: {fontWeight:'700', fontSize:18, lineHeight:25, color:'#122E29'},
  text: {fontSize:16, lineHeight:24, color:'#314E45'},
  availability: {borderTopWidth:StyleSheet.hairlineWidth, borderColor:'#DCE8E3', paddingTop:16,
    color:'#49635A', fontSize:15, lineHeight:22},
});
