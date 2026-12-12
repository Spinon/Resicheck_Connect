import React, {useState} from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';

type Props = {
  kind: 'company' | 'person';
  name: string;
  size?: number;
  authorizedImageUri?: string;
};

// Keep the same initials and colour when the row remounts or opens in a header.
const tones = [
  ['#D5F3E9', '#075747'], ['#E9E2FC', '#553893'], ['#DDEFFD', '#185884'],
  ['#FFE7D7', '#8D421F'], ['#FBE1EA', '#8A365A'],
] as const;

export function ConversationIdentity({kind, name, size = 44, authorizedImageUri}: Props) {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  const ends = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  const initials = ends.map(part => Array.from(part)[0]).join('').toLocaleUpperCase('pt-BR');
  const company = kind === 'company';
  const tone = Array.from(name.trim()).reduce((sum, char) => (sum * 31 + char.codePointAt(0)!) % tones.length, 0);
  const [backgroundColor, color] = tones[tone];
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.frame, {width: size, height: size, borderRadius: company ? Math.round(size / 4) : size / 2,
      backgroundColor}]}>
    <Text accessible={false} allowFontScaling={false} style={[styles.initials, {fontSize: Math.round(size * 0.34),
      color}]}>{initials || (company ? 'E' : 'C')}</Text>
    {authorizedImageUri && <AuthorizedImage key={kind + ':' + name + ':' + authorizedImageUri} uri={authorizedImageUri} company={company}/>}
  </View>;
}

function AuthorizedImage({uri, company}: {uri: string; company: boolean}) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <Image accessible={false} source={{uri}} resizeMode={company ? 'contain' : 'cover'}
    onError={() => setFailed(true)} style={styles.image}/>;
}

const styles = StyleSheet.create({
  frame: {alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0},
  initials: {fontWeight: '700'},
  image: {position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', backgroundColor: 'white'},
});
