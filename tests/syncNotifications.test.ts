import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordSyncResult, syncMessage } from '../src/syncNotifications.ts';
import type { SyncResult } from '../src/types.ts';

const result: SyncResult = { id: 'sync-one', success: true, completedAt: '2026-11-25T15:00:00Z', changes: { added: 2, updated: 1, deleted: 0 }, error: null };

test('manual completion followed by repeated polling produces only one toast', () => {
  const state = { lastSyncResultId: '', notification: null as SyncResult | null };
  recordSyncResult(state, result);
  assert.equal(state.notification?.id, result.id);
  state.notification = null;
  recordSyncResult(state, result);
  recordSyncResult(state, null);
  assert.equal(state.notification, null);
  recordSyncResult(state, { ...result, id: 'sync-two' });
  assert.equal(state.notification?.id, 'sync-two');
});

test('toast shows only nonzero differences or no changes, and preserves errors', () => {
  assert.equal(syncMessage(result), 'Calendar synced. 2 added, 1 updated.');
  assert.equal(syncMessage({ ...result, changes: { added: 0, updated: 0, deleted: 3 } }), 'Calendar synced. 3 deleted.');
  assert.equal(syncMessage({ ...result, changes: { added: 0, updated: 0, deleted: 0 } }), 'Calendar synced. No changes.');
  assert.match(syncMessage({ ...result, success: false, error: 'Access denied.' }), /sync failed\. Access denied\./);
});
