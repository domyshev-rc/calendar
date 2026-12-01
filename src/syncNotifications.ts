import type { SyncResult } from './types.ts';

export function recordSyncResult(state: { lastSyncResultId: string; notification: SyncResult | null }, result: SyncResult | null | undefined) {
  if (!result || state.lastSyncResultId === result.id) return;
  state.lastSyncResultId = result.id;
  state.notification = result;
}

export function syncMessage(result: SyncResult): string {
  if (!result.success) return `Calendar sync failed. ${result.error ?? 'Please try again.'}`;
  if (!result.changes) return 'Calendar synced.';
  const changes = Object.entries(result.changes).filter(([, count]) => count > 0).map(([label, count]) => `${count} ${label}`);
  return changes.length ? `Calendar synced. ${changes.join(', ')}.` : 'Calendar synced. No changes.';
}
