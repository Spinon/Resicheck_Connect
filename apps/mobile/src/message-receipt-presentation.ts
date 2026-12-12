import type {HistoryMessage} from '../../../packages/chat-client/src/text-history.ts';
import type {OwnMessageStatus} from './own-message-status-binding.ts';
import {messageCalendar} from './message-calendar.ts';

export function receiptLabel(state?: OwnMessageStatus['state']) {
  return state === 'read' ? 'Lida' : state === 'delivered' ? 'Entregue' : 'Enviada';
}

type Message = Pick<HistoryMessage,'id'|'senderId'|'senderRole'|'removedScope'|'acceptedAt'>;

// Derive from the current authorized history and receipt binding on every selection.
// Nothing is kept after the selection, message or conversation disappears.
export function selectedReceipt(
  selection: readonly string[], messages: readonly Message[], userId?: string,
  statuses?: readonly OwnMessageStatus[],
) {
  if (!userId || selection.length !== 1 || !statuses?.length) return null;
  const message = messages.find(item => item.id === selection[0]);
  if (!message || message.senderId !== userId || message.removedScope) return null;
  const status = statuses.find(item => item.messageId === message.id);
  const sent = messageCalendar(message.acceptedAt);
  if (!status || !sent) return null;
  const received = status.state !== 'server' && status.receivedAt !== null
    ? messageCalendar(status.receivedAt) : null;
  const read = received && status.state === 'read' && status.visualizedAt !== null
    ? messageCalendar(status.visualizedAt) : null;
  return {
    rows: [
      {label:'Enviada', time:sent.accessible},
      {label:'Entregue', time:received?.accessible},
      {label:'Lida', time:read?.accessible},
    ],
    note:message.senderRole === 'patient'
      ? 'A primeira leitura por um funcionário autorizado conta como leitura pela empresa.'
      : undefined,
  };
}
