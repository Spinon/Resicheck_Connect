import type {MemberRole} from '../../../packages/chat-client/src/membership-directory.ts';
import type {createMembershipHost} from './membership-host.ts';

type Directory = Pick<ReturnType<ReturnType<typeof createMembershipHost>['snapshot']>,
  'stage' | 'busy' | 'directoryLoaded' | 'memberCursor' | 'members' | 'patientDefault' | 'staffCompanies'>;

export type Experience = Readonly<{accountId: string} & (
  | {role: MemberRole; companyId: string; companyName: string}
  | {role: 'platform-admin'; companyId: null; companyName: null}
)>;

type Resolution =
  | {state: 'unavailable'}
  | {state: 'unlinked'; destinations: readonly ['search', 'settings']}
  | {state: 'choose'; choices: readonly Experience[]}
  | {state: 'active'; experience: Experience};

// Presentation only. Directory and admin verdict must belong to the current authenticated
// session. Pass the in-session selection only when reconciling a refresh. At login
// omit it so the existing customer default applies. No conversation is opened here.
export function resolveActiveExperience(
  accountId: string | null,
  directory: Directory,
  platformAdmin: boolean | null,
  previous?: Experience,
  requireChoice = false,
): Resolution {
  if (!accountId || platformAdmin === null || directory.busy) return {state: 'unavailable'};
  const choices: Experience[] = [];
  if (directory.stage === 'ready' && directory.directoryLoaded && directory.memberCursor === null) {
    const active = directory.members.filter(member => member.state === 'active');
    // Older compositions expect a single employer and fail closed on ambiguous rows.
    if (directory.staffCompanies !== 'directory-v1' && active.filter(member => member.role === 'staff').length > 1) return {state: 'unavailable'};
    for (const member of active) {
      choices.push({accountId, role: member.role, companyId: member.companyId, companyName: member.name});
    }
  } else if (directory.stage !== 'registration') {
    return {state: 'unavailable'};
  }

  if (platformAdmin) choices.push({accountId, role: 'platform-admin', companyId: null, companyName: null});
  if (!choices.length) return {state: 'unlinked', destinations: ['search', 'settings']};

  if (previous?.accountId === accountId) {
    const current = choices.find(choice => choice.role === previous.role && choice.companyId === previous.companyId);
    return current ? {state: 'active', experience: current} : {state: 'choose', choices};
  }

  if (requireChoice) return {state: 'choose', choices};
  if (choices.every(choice => choice.role === 'patient')) {
    // A null preference can mean the former default was revoked even with one company left.
    const preferred = choices.find(choice => choice.companyId === directory.patientDefault);
    return preferred ? {state: 'active', experience: preferred} : {state: 'choose', choices};
  }
  if (choices.length === 1) return {state: 'active', experience: choices[0]};
  return {state: 'choose', choices};
}

export function hasAlternativeRole(accountId: string | null, directory: Directory, platformAdmin: boolean) {
  const result = resolveActiveExperience(accountId, directory, platformAdmin, undefined, true);
  return result.state === 'choose' && result.choices.some(choice => choice.role !== result.choices[0].role);
}
