import type {OwnMembership} from '../../../packages/chat-client/src/membership-directory.ts';
import type {RecentHistoryRead} from '../../../packages/chat-client/src/recent-history-read.ts';

export type ImageRow = Readonly<{id:string; senderRole:'patient'|'staff'; acceptedAt:number}>;
export type GalleryPage = Readonly<{images:readonly ImageRow[]; nextBefore:number|null}>;
type Context = Readonly<{companyId:string; conversationId:string}>;

export function patientCompany(members:readonly OwnMembership[], selected:(Context & {kind:string})|null, scope:Context) {
  if (selected?.kind !== 'patient' || selected.companyId !== scope.companyId ||
      selected.conversationId !== scope.conversationId) return undefined;
  return members.find(m => m.role === 'patient' && m.state === 'active' &&
    m.companyId === scope.companyId && m.conversationId === scope.conversationId);
}

// The v3 RPC pages the authorized history as JSON. Keep only gallery metadata
// and advance by the oldest message, including when a window contains no images.
export async function readCompanyImagePage(scope:Context, current:()=>boolean, read:RecentHistoryRead,
  before:number|null, signal:AbortSignal):Promise<GalleryPage> {
  if (signal.aborted || !current()) throw Error('Conversa indisponível');
  const page = await read({companyId:scope.companyId, conversationId:scope.conversationId, before, limit:25}, signal);
  if (signal.aborted || !current()) throw Error('Conversa indisponível');
  const images:ImageRow[] = [];
  let oldest = before ?? Infinity;
  for (const row of page.items) {
    if (row.company_id !== scope.companyId || row.conversation_id !== scope.conversationId ||
        !Number.isSafeInteger(row.sequence) || row.sequence < 1 || row.sequence >= oldest)
      throw Error('Página indisponível');
    oldest = row.sequence;
    if (row.kind === 'image' && !row.removed_scope) images.push({id:row.id, senderRole:row.sender_role, acceptedAt:Date.parse(row.accepted_at)});
  }
  if (page.hasOlder && page.items.length !== 25) throw Error('Página incompleta');
  return {images, nextBefore:page.hasOlder ? oldest : null};
}
