import type {createConnectedNavigation} from './connected-navigation.ts';
import type {createMembershipHost} from './membership-host.ts';

type Route = ReturnType<ReturnType<typeof createConnectedNavigation>['snapshot']>;
type Members = Pick<ReturnType<typeof createMembershipHost>, 'snapshot' | 'loadInbox'>;

export function createStaffInboxReturn(members: Members, scope: () => {
  owner: object | null; route: Route; atMemberships: boolean;
}) {
  let saved: {owner: object; route: Route; query: string; onlyUnread?: boolean} | null = null;

  function update(capture: boolean) {
    const {owner, route, atMemberships} = scope();
    const directory = members.snapshot();
    const company = route.companyId;
    if (!owner || !atMemberships || route.screen !== 'inbox' || !company || directory.staffCompanies !== 'directory-v1') {
      saved = null;
      return;
    }
    if (saved && (saved.owner !== owner || saved.route !== route)) saved = null;
    // Suspension clears the directory and rows. Keep only the same route's
    // selection and filters until its fresh membership result arrives.
    if (directory.stage === 'paused' || (directory.stage === 'ready' && !directory.directoryLoaded)) return;
    if (directory.stage !== 'ready' || !directory.members.some(m =>
      m.companyId === company && (m.role === 'staff' || m.role === 'manager') && m.state === 'active')) {
      saved = null;
      return;
    }
    if (capture && directory.inboxCompany === company) {
      saved = {owner, route, query: directory.inboxQuery, onlyUnread: directory.inboxOnlyUnread};
      return;
    }
    if (directory.inboxCompany !== null) {
      saved = null;
      return;
    }
    if (!capture && !directory.busy && saved) {
      const {query, onlyUnread} = saved;
      saved = null;
      return members.loadInbox(company, query, onlyUnread);
    }
  }
  return {capture: () => { update(true); }, resume: () => update(false)};
}
