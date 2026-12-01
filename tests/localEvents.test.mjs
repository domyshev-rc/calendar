import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openCalendarDatabase } from '../server/database.mjs';
import { expandLocalEvent, validateLocalEvent } from '../server/localEvents.mjs';

const base = { title: 'Personal event', start: '2026-03-20T09:00:00Z', end: '2026-03-20T09:30:00Z', timeZone: 'Europe/Madrid', recurrence: null, until: null };
const definition = frequency => ({ ...validateLocalEvent({ ...base, recurrence: frequency }), id: 'local:test' });

test('daily, weekly, and biweekly events retain their local clock time over DST', () => {
  for (const [frequency, expected] of [['daily', '2026-03-30T08:00:00Z'], ['weekly', '2026-04-03T08:00:00Z'], ['biweekly', '2026-04-03T08:00:00Z']]) {
    const occurrences = expandLocalEvent(definition(frequency), '2026-03-30T00:00:00Z', '2026-04-04T00:00:00Z');
    assert.ok(occurrences.some(event => event.start === expected), frequency);
    assert.ok(occurrences.every(event => Date.parse(event.end) - Date.parse(event.start) === 1800000));
    assert.ok(occurrences.every(event => event.source === 'local' && event.seriesId === 'local:test'));
  }
});

test('monthly events skip missing dates, include the repeat-until day, and stop afterward', () => {
  const monthly = { ...definition('monthly'), start: '2026-01-31T09:00:00Z', end: '2026-01-31T09:30:00Z', until: '2026-03-31' };
  const events = expandLocalEvent(monthly, '2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z');
  assert.deepEqual(events.map(event => event.start), ['2026-01-31T09:00:00Z', '2026-03-31T08:00:00Z']);
});

test('local events persist, survive an empty Exchange sync, and support single and series skips', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bestday-local-'));
  const path = join(directory, 'calendar.sqlite');
  let db = openCalendarDatabase(path);
  const start = '2026-03-20T00:00:00Z';
  const end = '2026-04-05T00:00:00Z';
  try {
    const single = db.createLocalEvent(base);
    const series = db.createLocalEvent({ ...base, title: 'Repeated event', recurrence: 'biweekly' });
    db.replaceSnapshot({ start, end, calendars: [], events: [], syncedAt: start });
    db.close();
    db = openCalendarDatabase(path);
    let events = db.read(start, end).events;
    assert.equal(events.filter(event => event.source === 'local').length, 3);
    assert.equal(events.find(event => event.id === single.id).accountName, 'Local');
    const occurrence = events.find(event => event.seriesId === series.id);
    db.setSkipped(occurrence.id, 'series', true, 'Europe/Madrid');
    events = db.read(start, end).events;
    assert.equal(events.filter(event => event.skipped).length, 2);
    assert.equal(Boolean(events.find(event => event.id === single.id).skipped), false);
    db.setSkipped(occurrence.id, 'meeting', false, 'Europe/Madrid');
    assert.equal(db.read(start, end).events.filter(event => event.skipped).length, 1);
    db.setSkipped(occurrence.id, 'series', false, 'Europe/Madrid');
    assert.equal(db.read(start, end).events.some(event => event.skipped), false);
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('old imported rows receive source and account metadata without becoming sync changes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'bestday-source-'));
  const path = join(directory, 'calendar.sqlite');
  const imported = { id: 'old-event', calendarId: 'work', title: 'Existing event', start: base.start, end: base.end };
  const snapshot = { start: '2026-03-20T00:00:00Z', end: '2026-03-21T00:00:00Z', calendars: [], events: [imported], syncedAt: base.start };
  let db = openCalendarDatabase(path);
  db.replaceSnapshot(snapshot);
  db.close();
  const legacy = new DatabaseSync(path);
  legacy.prepare('UPDATE events SET payload = ?').run(JSON.stringify(imported));
  legacy.close();
  db = openCalendarDatabase(path, { accountNames: { work: 'person@example.com' } });
  try {
    const event = db.read(snapshot.start, snapshot.end).events[0];
    assert.equal(event.source, 'exchange');
    assert.equal(event.accountName, 'person@example.com');
    assert.deepEqual(db.replaceSnapshot(snapshot), { added: 0, updated: 0, deleted: 0 });
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('invalid event duration, frequency, time zone, and repeat end are rejected', () => {
  assert.throws(() => validateLocalEvent({ ...base, end: base.start }));
  assert.throws(() => validateLocalEvent({ ...base, recurrence: 'hourly' }));
  assert.throws(() => validateLocalEvent({ ...base, timeZone: 'invalid/zone' }));
  assert.throws(() => validateLocalEvent({ ...base, recurrence: 'daily', until: '2026-03-19' }));
});
