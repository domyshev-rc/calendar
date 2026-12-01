import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { matchesSkipRule, skipRule } from './skipping.mjs';
import { expandLocalEvent, validateLocalEvent } from './localEvents.mjs';
import { randomUUID } from 'node:crypto';

export function openCalendarDatabase(path, { accountNames = {} } = {}) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, calendar_id TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, payload TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_range ON events(start, end);
    CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS skip_overrides (event_id TEXT PRIMARY KEY, skipped INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS skip_rules (rule TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS local_events (id TEXT PRIMARY KEY, payload TEXT NOT NULL);`);
  const insert = db.prepare('INSERT OR REPLACE INTO events VALUES (?, ?, ?, ?, ?)');
  const meta = db.prepare('INSERT OR REPLACE INTO metadata VALUES (?, ?)');
  const imported = event => ({ ...event, source: 'exchange', accountName: accountNames[event.calendarId] ?? event.accountName ?? 'Exchange' });
  // Backfill provenance once for records imported before source tracking existed.
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of db.prepare('SELECT id, payload FROM events').all()) {
      const previous = JSON.parse(row.payload);
      const next = imported(previous);
      if (!isDeepStrictEqual(previous, next)) db.prepare('UPDATE events SET payload = ? WHERE id = ?').run(JSON.stringify(next), row.id);
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  const definitions = () => db.prepare('SELECT payload FROM local_events').all().map(row => JSON.parse(row.payload));
  function findLocalEvent(id) {
    const definition = definitions().find(event => id === event.id || id.startsWith(`${event.id}@`));
    if (!definition) return null;
    if (!definition.recurrence) return expandLocalEvent(definition, definition.start, definition.end)[0];
    const occurrenceStart = id.slice(definition.id.length + 1);
    if (!Number.isFinite(Date.parse(occurrenceStart))) return null;
    return expandLocalEvent(definition, occurrenceStart, new Date(Date.parse(occurrenceStart) + 1).toISOString()).find(event => event.id === id) ?? null;
  }
  function decorate(event, rules, overrides) {
    const seriesSkipped = rules.some(rule => matchesSkipRule(event, rule));
    const override = overrides.get(event.id);
    if (override === undefined && !seriesSkipped) return event;
    return { ...event, skipped: override === undefined ? seriesSkipped : Boolean(override), seriesSkipped };
  }
  return {
    createLocalEvent(value) {
      const definition = { ...validateLocalEvent(value), id: `local:${randomUUID()}`, source: 'local', accountName: 'Local' };
      db.prepare('INSERT INTO local_events VALUES (?, ?)').run(definition.id, JSON.stringify(definition));
      return definition;
    },
    setSkipped(id, scope, skipped, timeZone) {
      const row = db.prepare('SELECT payload FROM events WHERE id = ?').get(id);
      const event = row ? JSON.parse(row.payload) : findLocalEvent(id);
      if (!event) throw new Error('Meeting not found. Sync your calendar and try again.');
      if (scope === 'meeting') {
        db.prepare('INSERT OR REPLACE INTO skip_overrides VALUES (?, ?)').run(id, Number(skipped));
      } else {
        const rule = skipRule(event, timeZone);
        db.exec('BEGIN IMMEDIATE');
        try {
          if (skipped) db.prepare('INSERT OR IGNORE INTO skip_rules VALUES (?)').run(JSON.stringify(rule));
          else {
            for (const saved of db.prepare('SELECT rule FROM skip_rules').all()) {
              if (matchesSkipRule(event, JSON.parse(saved.rule))) db.prepare('DELETE FROM skip_rules WHERE rule = ?').run(saved.rule);
            }
          }
          // A chain action also replaces earlier per-meeting decisions in that chain.
          for (const saved of db.prepare('SELECT id, payload FROM events').all()) {
            if (matchesSkipRule(JSON.parse(saved.payload), rule)) db.prepare('DELETE FROM skip_overrides WHERE event_id = ?').run(saved.id);
          }
          for (const saved of db.prepare('SELECT event_id FROM skip_overrides').all()) {
            if (saved.event_id.startsWith('local:')) {
              const local = findLocalEvent(saved.event_id);
              if (local && matchesSkipRule(local, rule)) db.prepare('DELETE FROM skip_overrides WHERE event_id = ?').run(saved.event_id);
            }
          }
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      }
    },
    replaceSnapshot(snapshot) {
      if (!Array.isArray(snapshot.events) || !Array.isArray(snapshot.calendars) || !snapshot.start || !snapshot.end) throw new Error('Invalid calendar snapshot.');
      db.exec('BEGIN IMMEDIATE');
      try {
        const incoming = new Map(snapshot.events.map(event => [event.id, imported(event)]));
        const previous = db.prepare('SELECT id FROM events WHERE start < ? AND end > ?').all(snapshot.end, snapshot.start);
        const changes = { added: 0, updated: 0, deleted: previous.filter(event => !incoming.has(event.id)).length };
        const find = db.prepare('SELECT payload FROM events WHERE id = ?');
        for (const event of incoming.values()) {
          const saved = find.get(event.id);
          if (!saved) changes.added++;
          else if (!isDeepStrictEqual(JSON.parse(saved.payload), event)) changes.updated++;
        }
        // Replace only the authoritative window, including removals and moved occurrences.
        db.prepare('DELETE FROM events WHERE start < ? AND end > ?').run(snapshot.end, snapshot.start);
        for (const event of incoming.values()) insert.run(event.id, event.calendarId, event.start, event.end, JSON.stringify(event));
        for (const key of ['calendars', 'start', 'end', 'syncedAt']) meta.run(key, JSON.stringify(snapshot[key]));
        db.exec('COMMIT');
        return changes;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    read(start, end) {
      const metadata = Object.fromEntries(db.prepare('SELECT key, value FROM metadata').all().map(row => [row.key, JSON.parse(row.value)]));
      const rules = db.prepare('SELECT rule FROM skip_rules').all().map(row => JSON.parse(row.rule));
      const overrides = new Map(db.prepare('SELECT event_id, skipped FROM skip_overrides').all().map(row => [row.event_id, row.skipped]));
      return {
        calendars: metadata.calendars ?? [],
        syncedAt: metadata.syncedAt ?? null,
        windowStart: metadata.start ?? null,
        windowEnd: metadata.end ?? null,
        events: [
          ...db.prepare('SELECT payload FROM events WHERE start < ? AND end > ? ORDER BY start, id').all(end, start).map(row => JSON.parse(row.payload)),
          ...definitions().flatMap(event => expandLocalEvent(event, start, end)),
        ].map(event => decorate(event, rules, overrides)),
      };
    },
    close() { db.close(); },
  };
}
