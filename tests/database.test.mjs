import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openCalendarDatabase } from '../server/database.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const start = '2026-11-25T00:00:00Z';
const end = '2026-11-26T00:00:00Z';
const meeting = { id: 'meeting', calendarId: 'work', start: '2026-11-25T09:00:00Z', end: '2026-11-25T10:00:00Z', title: 'Original', source: 'exchange', accountName: 'Exchange' };
const snapshot = events => ({ events, calendars: [{ id: 'work', title: 'Work' }], start, end, syncedAt: start });

test('sync differences count additions, content changes, and deletions without counting identical imports', () => {
  const db = openCalendarDatabase(':memory:');
  try {
    const removed = { ...meeting, id: 'removed' };
    const unchanged = { ...meeting, id: 'unchanged' };
    assert.deepEqual(db.replaceSnapshot(snapshot([meeting, removed, unchanged])), { added: 3, updated: 0, deleted: 0 });
    db.setSkipped(unchanged.id, 'meeting', true, 'Europe/Madrid');
    const updated = { ...meeting, title: 'Changed title' };
    const added = { ...meeting, id: 'added' };
    const reordered = Object.fromEntries(Object.entries(unchanged).reverse());
    const next = snapshot([updated, added, reordered]);
    assert.deepEqual(db.replaceSnapshot(next), { added: 1, updated: 1, deleted: 1 });
    assert.deepEqual(db.replaceSnapshot({ ...next, syncedAt: end }), { added: 0, updated: 0, deleted: 0 });
    assert.equal(db.read(start, end).events.find(event => event.id === unchanged.id).skipped, true);
  } finally { db.close(); }
});

test('shifting the sync window does not count retained events outside the window as deleted or newly added', () => {
  const db = openCalendarDatabase(':memory:');
  const previousDay = { ...meeting, id: 'previous-day', start: '2026-11-24T09:00:00Z', end: '2026-11-24T10:00:00Z' };
  const wide = { ...snapshot([previousDay, meeting]), start: '2026-11-24T00:00:00Z' };
  try {
    db.replaceSnapshot(wide);
    assert.deepEqual(db.replaceSnapshot(snapshot([meeting])), { added: 0, updated: 0, deleted: 0 });
    assert.deepEqual(db.replaceSnapshot(wide), { added: 0, updated: 0, deleted: 0 });
  } finally { db.close(); }
});

test('repeated synchronization is idempotent and propagates updates and removals', () => {
  const db = openCalendarDatabase(':memory:');
  try {
    db.replaceSnapshot(snapshot([meeting]));
    db.replaceSnapshot(snapshot([meeting]));
    assert.equal(db.read(start, end).events.length, 1);
    const moved = { ...meeting, id: 'moved-occurrence', title: 'Rescheduled', start: '2026-11-25T12:00:00Z', end: '2026-11-25T13:00:00Z' };
    db.replaceSnapshot(snapshot([moved]));
    assert.deepEqual(db.read(start, end).events, [moved]);
    db.replaceSnapshot(snapshot([]));
    assert.deepEqual(db.read(start, end).events, []);
  } finally { db.close(); }
});

test('a failed import rolls back without erasing the last successful snapshot', () => {
  const db = openCalendarDatabase(':memory:');
  try {
    db.replaceSnapshot(snapshot([meeting]));
    assert.throws(() => db.replaceSnapshot(snapshot([{ id: 'broken' }])));
    assert.deepEqual(db.read(start, end).events, [meeting]);
  } finally { db.close(); }
});

test('single-meeting skips survive synchronization and can be restored independently', () => {
  const db = openCalendarDatabase(':memory:');
  try {
    const sibling = { ...meeting, id: 'sibling' };
    db.replaceSnapshot(snapshot([meeting, sibling]));
    db.setSkipped(meeting.id, 'meeting', true, 'Europe/Madrid');
    db.replaceSnapshot(snapshot([meeting, sibling]));
    let events = db.read(start, end).events;
    assert.equal(events.find(event => event.id === meeting.id).skipped, true);
    assert.equal(Boolean(events.find(event => event.id === sibling.id).skipped), false);
    db.setSkipped(meeting.id, 'meeting', false, 'Europe/Madrid');
    events = db.read(start, end).events;
    assert.equal(events.find(event => event.id === meeting.id).skipped, false);
  } finally { db.close(); }
});

test('series rules match local clock time across DST and apply to future imports only in the same calendar', () => {
  const db = openCalendarDatabase(':memory:');
  const winter = { ...meeting, start: '2026-03-20T09:00:00Z', end: '2026-03-20T10:00:00Z' };
  const summer = { ...meeting, id: 'summer', start: '2026-04-03T08:00:00Z', end: '2026-04-03T09:00:00Z' };
  const otherTime = { ...summer, id: 'other-time', start: '2026-04-03T09:00:00Z', end: '2026-04-03T10:00:00Z' };
  const otherEnd = { ...summer, id: 'other-end', end: '2026-04-03T09:30:00Z' };
  const otherCalendar = { ...summer, id: 'other-calendar', calendarId: 'personal' };
  const otherTitle = { ...summer, id: 'other-title', title: 'Different title' };
  const rangeStart = '2026-03-01T00:00:00Z';
  const rangeEnd = '2026-05-01T00:00:00Z';
  const batch = events => ({ ...snapshot(events), start: rangeStart, end: rangeEnd });
  try {
    db.replaceSnapshot(batch([winter]));
    db.setSkipped(winter.id, 'series', true, 'Europe/Madrid');
    db.replaceSnapshot(batch([winter, summer, otherTime, otherEnd, otherCalendar, otherTitle]));
    let events = db.read(rangeStart, rangeEnd).events;
    assert.deepEqual(events.filter(event => event.skipped).map(event => event.id).sort(), ['meeting', 'summer']);
    db.setSkipped(summer.id, 'meeting', false, 'Europe/Madrid');
    events = db.read(rangeStart, rangeEnd).events;
    assert.equal(events.find(event => event.id === summer.id).skipped, false);
    assert.equal(events.find(event => event.id === winter.id).skipped, true);
    db.setSkipped(winter.id, 'series', true, 'Europe/Madrid');
    assert.equal(db.read(rangeStart, rangeEnd).events.find(event => event.id === summer.id).skipped, true);
    db.setSkipped(winter.id, 'series', false, 'Europe/Madrid');
    assert.equal(db.read(rangeStart, rangeEnd).events.some(event => event.skipped), false);
  } finally { db.close(); }
});

test('skip decisions survive database reopening', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dayline-skip-test-'));
  let db = openCalendarDatabase(join(directory, 'calendar.sqlite'));
  try {
    db.replaceSnapshot(snapshot([meeting]));
    db.setSkipped(meeting.id, 'series', true, 'Europe/Madrid');
    db.close();
    db = openCalendarDatabase(join(directory, 'calendar.sqlite'));
    assert.equal(db.read(start, end).events[0].skipped, true);
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
});
