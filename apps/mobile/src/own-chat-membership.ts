import type {MemberCursor, OwnMembership} from '../../../packages/chat-client/src/membership-directory.ts';

// The directory is ordered by company, then role. A page can end between
// the patient and staff rows of the same company.
export function ownChatMembership(members: readonly OwnMembership[], companyId: string,
  cursor: MemberCursor | null): OwnMembership | undefined {
  if (cursor && cursor.companyId <= companyId) return undefined;
  if (members.some(m => m.companyId === companyId && (m.role === 'staff' || m.role === 'manager') && m.state === 'active')) return undefined;
  return members.find(m => m.companyId === companyId && m.role === 'patient' && m.state === 'active' && m.conversationId);
}
