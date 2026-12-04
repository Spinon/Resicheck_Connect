import React from 'react';
import {registerRootComponent} from 'expo';
import {AppState, DeviceEventEmitter, Linking, NativeModules, Pressable, Text, View} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {MembershipInviteSurface} from '../../../../../apps/mobile/src/MembershipInviteSurface';
import {bindNativeMembershipInviteLinks} from '../../../../../apps/mobile/src/membership-invite-links';
import {createMembershipInviteBinding} from '../../../../../apps/mobile/src/membership-invite-binding';
import {createMembershipSecretLinkCodec} from '../../../../../packages/chat-client/src/membership-secret-link';

import {createPrivacyAccessRecentRuntimeCore} from '../../../../../apps/mobile/src/privacy-access-recent-core';

const origin = 'https://connect.resicheck.com.br';
const id = (n) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const [north, south, user, invite] = [1, 2, 3, 4].map(id);
const codec = createMembershipSecretLinkCodec({origin});
// Inert fixture value, accepted only by this offline adapter.
const localLink = codec.encode({kind: 'staff', companyId: south, inviteId: invite, token: 'fe'.repeat(32)});
const subscribe = () => () => {};
const company = {id: south, name: 'Oficina Sul', address: '', phone: ''};

function createFixture(isPlural) {
  let accepted = 0;
  const lease = {
    userId: user, sessionKey: 'local-qa',
    membershipLinkCompany: async (target) => target === south ? [company] : [],
    membershipLinks: async ({name, params}) => {
      if (!isPlural() || name !== 'accept_membership_secret_link_v1' || params.p_expected_company !== south ||
          params.p_invite !== invite || params.p_token !== codec.parse(localLink).token || params.p_kind !== 'staff') {
        return {data: null, error: {code: '42501'}};
      }
      accepted++;
      return {error: null, data: {inviteId: invite, companyId: south, kind: 'staff', state: 'active', conversationId: null}};
    },
  };
  const app = {
    auth: {resume() {}, snapshot: () => ({status: 'authenticated', userId: user, companyId: null}), currentLease: () => lease, subscribe},
    gate: {matches: candidate => candidate === lease, subscribe},
    recent: {subscribe, snapshot: () => ({route: 'idle', host: null})},
    patientEntry: {subscribe, snapshot: () => ({stage: 'ready'})},
    registration: {subscribe, snapshot: () => ({profile: {kind: 'profile', name: 'Atendente de Norte'}})},
    members: {subscribe, reload: async () => true, snapshot: () => ({
      stage: 'ready', scopeKey: 1, busy: false, staffCompanies: isPlural() ? 'directory-v1' : undefined,
      members: (accepted ? [north, south] : [north]).map(companyId => ({companyId, role: 'staff', state: 'active'})),
    })},
  };
  const host = createMembershipInviteBinding({app, options: {protocol: 'secret-v1', origin, share: async () => {}},
    createId: () => id(5), now: Date.now});
  let focused = true;
  const foreground = {
    current: () => AppState.currentState === 'active' && focused,
    subscribe: listener => {
      const emit = () => listener(foreground.current());
      const stops = [AppState.addEventListener('change', emit),
        AppState.addEventListener('focus', () => { focused = true; emit(); }),
        AppState.addEventListener('blur', () => { focused = false; emit(); })];
      return () => stops.forEach(stop => stop.remove());
    },
  };
  const privacy = createPrivacyAccessRecentRuntimeCore({
    createApp: () => ({...app, suspend: () => host.suspend(), resume: () => host.resume(), dispose: () => host.close()}),
    native: NativeModules.ConnectPrivacyCurtain, foreground,
  });
  return {host, privacy, accepted: () => accepted};
}

function Session() {
  const [plural, setPlural] = React.useState(false);
  const mode = React.useRef(false);
  const [test] = React.useState(() => createFixture(() => mode.current));
  React.useSyncExternalStore(test.host.subscribe, test.host.snapshot);
  const {readyEpoch} = React.useSyncExternalStore(test.privacy.subscribe, test.privacy.snapshot);
  React.useEffect(() => {
    const unbind = bindNativeMembershipInviteLinks(Linking, origin, raw => {
      if (raw === localLink) test.host.openUrl(raw);
    });
    return () => { unbind(); test.privacy.dispose(); };
  }, [test]);
  if (readyEpoch === null) return <View/>;
  return <View collapsable={false} nativeID={'connect-private-ready-' + readyEpoch} style={{flex: 1}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Trocar modo de QA" onPress={() => {
      test.host.clear(); mode.current = !mode.current; setPlural(mode.current);
    }}><Text>{plural ? 'Multivínculo ligado' : 'Multivínculo desligado'}</Text></Pressable>
    <Text>{test.accepted() ? 'Vínculos de QA: Norte e Sul' : 'Vínculos de QA: Norte'}</Text>
    <Text>{'Aceites enviados: ' + test.accepted()}</Text>
    <MembershipInviteSurface host={test.host}>
      <Pressable accessibilityRole="button" accessibilityLabel="Encaminhar convite sintético"
        onPress={() => DeviceEventEmitter.emit('url', {url: localLink})}>
        <Text>Encaminhar convite sintético</Text>
      </Pressable>
    </MembershipInviteSurface>
  </View>;
}
function App() {
  return <SafeAreaProvider><SafeAreaView style={{flex: 1}}><Session/></SafeAreaView></SafeAreaProvider>;
}
registerRootComponent(App);
