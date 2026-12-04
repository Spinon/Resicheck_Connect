import React, {useSyncExternalStore} from 'react';
import {ScrollView, Text, View} from 'react-native';
import {uuid} from 'expo-modules-core';
import {ConnectedAppBar, SettingsRow} from '../src/ConnectedSettingsView.tsx';
import type {ConnectIconName} from '../src/ConnectIcon.tsx';
import {FeedbackAccountMenu, type FeedbackMenuActions, type RoleMenuNavigation} from '../src/FeedbackAccountMenu.tsx';
import {useMembershipAdminEntry} from '../src/MembershipAdminSurface.tsx';
import {MembershipInviteSurface} from '../src/MembershipInviteSurface.tsx';
import type {createConnectedCompanyRegistry} from '../src/connected-company-registry.ts';
import type {createConnectedNavigation} from '../src/connected-navigation.ts';
import {ExperienceEntryView} from './ExperienceEntryView.tsx';

export const AndroidExperiencePreview = React.createContext<boolean|'directory-v1'>(false);

const layout = {
  Panel: ({title, description, children}: {title: string; description?: string; children: React.ReactNode}) =>
    <View style={{flex: 1}}><ConnectedAppBar title={title}/>
      <ScrollView contentContainerStyle={{paddingHorizontal: 20, paddingVertical: 12}}>
        {description && <Text style={{fontSize: 17, marginVertical: 8}}>{description}</Text>}
        {children}
      </ScrollView>
    </View>,
  Action: ({label, icon, onClick}: {label: string; icon: ConnectIconName; onClick: () => void}) =>
    <SettingsRow label={label} icon={icon} onPress={onClick}/>,
  Status: ({children}: {children: React.ReactNode}) => <Text accessibilityLiveRegion="polite">{children}</Text>,
};

type App = Pick<ReturnType<typeof createConnectedCompanyRegistry>,
  'auth' | 'members' | 'invites' | 'membershipAdmin' | 'moderationEnabled'>;

export function AndroidExperienceEntry({app, navigation, selection, onEntered, roleNavigation, requireChoice, staffSelection}: {
  roleNavigation?: RoleMenuNavigation; requireChoice: boolean; staffSelection?: boolean;
  selection: NonNullable<React.ComponentProps<typeof ExperienceEntryView>['selection']>;
  app: App; navigation: ReturnType<typeof createConnectedNavigation>; onEntered: (key: string) => void;
}) {
  const members = useSyncExternalStore(app.members.subscribe, app.members.snapshot);
  const admin = useMembershipAdminEntry(app.membershipAdmin);
  const session = app.auth.currentLease();
  if (!session) return null;
  const bound = navigation.bind();
  function enter(action: () => boolean) {
    if (session && bound.current() && action() && bound.current()) onEntered(session.sessionKey);
  }
  function openArea(area: 'team' | 'inbox', id: string) {
    const role = area === 'team' ? 'manager' : 'staff';
    const directory = app.members.snapshot();
    if (directory.busy || !directory.members.some(m => m.companyId === id && m.role === role && m.state === 'active')) return false;
    if (!bound.company(area, id)) return false;
    if (area === 'team') void app.members.loadTeam(id);
    else void app.members.loadInbox(id);
    return true;
  }
  const entry = (actions: FeedbackMenuActions, ready: boolean) =>
    <ExperienceEntryView key={session.sessionKey} layout={layout} requireChoice={requireChoice} staffSelection={staffSelection} selection={selection} accountId={session.userId} directory={members}
      adminReady={ready} onAdmin={actions.onPlatformAdmin} onCompanies={()=>enter(()=>bound.go('companies'))}
      onLink={()=>enter(()=>bound.go('search'))} onSettings={()=>enter(()=>bound.go('settings'))}
      onChat={id=>enter(()=>{
        const current = app.members.snapshot();
        return !current.busy && !current.members.some(m=>m.companyId===id && m.role==='staff' && m.state==='active')
          && app.members.selectPatient(id) && bound.go('conversations');
      })}
      onInbox={id=>enter(()=>openArea('inbox', id))} onTeam={id=>enter(()=>openArea('team', id))}
      onMore={()=>{void app.members.moreMemberships();}} onRetry={()=>{void app.members.reload();}}/>;
  return <MembershipInviteSurface host={app.invites}>{session.feedback || (app.moderationEnabled && session.membershipAdmin)
    ? <FeedbackAccountMenu key={session.sessionKey} rpc={session.feedback} roleNavigation={roleNavigation}
        adminRpc={app.moderationEnabled ? session.membershipAdmin : undefined} membership={app.membershipAdmin}
        createId={uuid.v4}>{entry}</FeedbackAccountMenu>
    : entry({onPlatformAdmin: admin.available ? ()=>app.membershipAdmin?.begin() : undefined}, !admin.checking)}
  </MembershipInviteSurface>;
}
