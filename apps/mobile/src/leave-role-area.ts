import type {createConnectedNavigation} from './connected-navigation.ts';
import type {createConnectedCompanyRegistry} from './connected-company-registry.ts';

type Navigation = ReturnType<typeof createConnectedNavigation>;
type App = Pick<ReturnType<typeof createConnectedCompanyRegistry>, 'members' | 'recent'>;

// The caller handles drafts and pending sends before retiring the captured area.
export function leaveRoleArea(app: App, navigation: Navigation, bound: ReturnType<Navigation['bind']>,
  route: ReturnType<Navigation['snapshot']>): boolean {
  if (!bound.current() || navigation.snapshot() !== route || app.members.snapshot().busy) return false;
  const recent = app.recent.snapshot();
  if (recent.route === 'chat') {
    void app.recent.back();
  } else if (route.screen === 'team' && recent.route === 'memberships') {
    void app.members.reload();
  } else return false;
  const members = app.members.snapshot();
  return !members.context && !members.managedCompany && !app.recent.snapshot().host && bound.go('companies');
}
