import { createFcmTransport } from './fcm-transport.mjs';

// The trusted DB connection supplies node-postgres-style parameter binding.
// Keep the provider token private and recheck the exact session on every dispatch.
export function createFcmDispatcher({ query, pendingOnly = false, ...transport }) {
  if (typeof query !== 'function') throw Error('Private database connection required');
  return createFcmTransport({
    ...transport,
    async resolveToken({ kind, id, installation }) {
      if (pendingOnly) {
        const {rows} = await query('select registration_token from connect_push.resolve_pending($1,$2::uuid,$3::uuid)',
          [kind,id,installation]);
        return rows.length === 1 ? rows[0].registration_token : null;
      }
      const statement = kind === 'message'
        ? 'select registration_token from connect_push.destinations($1::uuid, $2::uuid)'
        : 'select registration_token from connect_push.pending_challenge($1::uuid, $2::uuid)';
      const { rows } = await query(statement, [id, installation]);
      return rows.length === 1 ? rows[0].registration_token : null;
    }
  });
}
