import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayRange, formatCountdown, meetingsForDay, meetingMinutes, meetingOverlaps, meetingStatus, nextMeetingToday, shiftDay, weekOfMonth } from '../src/calendar.ts';
import type { Meeting } from '../src/types.ts';

function event(id: string, start: string, end: string, allDay = false): Meeting {
  return { id, calendarId: 'work', title: id, start, end, allDay, organizer: '', location: '', joinUrl: '', attendeeCount: 0 };
}

test('daily view includes meetings from midnight, retains completed events, and excludes the next day', () => {
  process.env.TZ = 'Europe/Madrid';
  const meetings = [
    event('later', '2026-11-25T12:00:00Z', '2026-11-25T13:00:00Z'),
    event('early', '2026-11-24T23:00:00Z', '2026-11-24T23:30:00Z'),
    event('next-day', '2026-11-25T23:00:00Z', '2026-11-26T00:00:00Z'),
    event('ends-at-midnight', '2026-11-24T22:00:00Z', '2026-11-24T23:00:00Z'),
    event('overnight', '2026-11-24T22:00:00Z', '2026-11-25T01:00:00Z'),
  ];
  assert.deepEqual(meetingsForDay(meetings, '2026-11-25', 'work').map(item => item.id), ['overnight', 'early', 'later']);
});

test('local midnight boundaries respect daylight saving changes', () => {
  process.env.TZ = 'Europe/Madrid';
  const spring = dayRange('2026-03-29');
  const autumn = dayRange('2026-10-25');
  assert.equal((Date.parse(spring.end) - Date.parse(spring.start)) / 3_600_000, 23);
  assert.equal((Date.parse(autumn.end) - Date.parse(autumn.start)) / 3_600_000, 25);
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
});

test('overlapping meetings count occupied time once and all-day events do not inflate it', () => {
  assert.equal(meetingMinutes([
    event('one', '2026-11-25T10:00:00Z', '2026-11-25T11:00:00Z'),
    event('two', '2026-11-25T10:30:00Z', '2026-11-25T11:30:00Z'),
    event('all-day', '2026-11-24T23:00:00Z', '2026-11-25T23:00:00Z', true),
  ]), 90);
});

test('meeting transitions use exact start and end boundaries', () => {
  const meeting = event('test', '2026-11-25T10:00:00Z', '2026-11-25T11:00:00Z');
  assert.equal(meetingStatus(meeting, Date.parse(meeting.start) - 1), 'upcoming');
  assert.equal(meetingStatus(meeting, Date.parse(meeting.start)), 'live');
  assert.equal(meetingStatus(meeting, Date.parse(meeting.end)), 'past');
});

test('search matches local start hours, minute fragments, and full or partial clock times', () => {
  process.env.TZ = 'Europe/Madrid';
  const meetings = [
    event('morning', '2026-11-25T11:00:00+01:00', '2026-11-25T12:00:00+01:00'),
    event('planning', '2026-11-25T11:20:00+01:00', '2026-11-25T12:00:00+01:00'),
    event('afternoon', '2026-11-25T15:20:00+01:00', '2026-11-25T16:00:00+01:00'),
    event('minutes-only', '2026-11-25T10:11:00+01:00', '2026-11-25T11:00:00+01:00'),
    event('all-day', '2026-11-25T00:00:00+01:00', '2026-11-26T00:00:00+01:00', true),
  ];
  const find = (query: string) => meetingsForDay(meetings, '2026-11-25', 'work', query).map(item => item.id);
  assert.deepEqual(find('11'), ['morning', 'planning']);
  assert.deepEqual(find(':20'), ['planning', 'afternoon']);
  assert.deepEqual(find('11:20'), ['planning']);
  assert.deepEqual(find(' 11:2 '), ['planning']);
  assert.deepEqual(find('11:'), ['morning', 'planning']);
  assert.deepEqual(find(':2'), ['planning', 'afternoon']);
  assert.deepEqual(find(' PLANNING '), ['planning']);
  assert.deepEqual(find('00'), []);
  assert.deepEqual(find('25:20'), []);
});


test('week-of-month numbering follows Monday-based calendar rows', () => {
  assert.equal(weekOfMonth('2026-11-01'), 1);
  assert.equal(weekOfMonth('2026-11-02'), 2);
  assert.equal(weekOfMonth('2026-11-26'), 5);
  assert.equal(weekOfMonth('2026-11-30'), 6);
  assert.equal(weekOfMonth('2026-12-01'), 1);
});


test('next-up skips started, skipped, all-day, and next-day events and advances at the exact start', () => {
  process.env.TZ = 'Europe/Madrid';
  const first = event('first', '2026-11-26T10:30:00+01:00', '2026-11-26T11:00:00+01:00');
  const next = event('next', '2026-11-26T10:45:00+01:00', '2026-11-26T11:30:00+01:00');
  const events = [
    next,
    { ...event('skipped', '2026-11-26T10:35:00+01:00', '2026-11-26T11:00:00+01:00'), skipped: true },
    event('all-day', '2026-11-26T00:00:00+01:00', '2026-11-27T00:00:00+01:00', true),
    event('tomorrow', '2026-11-27T10:30:00+01:00', '2026-11-27T11:00:00+01:00'),
    first,
  ];
  assert.equal(nextMeetingToday(events, Date.parse(first.start) - 1000)?.id, first.id);
  assert.equal(nextMeetingToday(events, Date.parse(first.start))?.id, next.id);
  assert.equal(nextMeetingToday(events, Date.parse(next.start)), undefined);
  assert.equal(formatCountdown(first.start, Date.parse(first.start) - 3_661_000), '01:01:01');
  assert.equal(formatCountdown(first.start, Date.parse(first.start) - 1), '00:00:01');
  assert.equal(formatCountdown(first.start, Date.parse(first.start) + 1), '00:00:00');
});


test('overlaps detect nested and non-adjacent conflicts but exclude touching, skipped, and all-day events', () => {
  const long = event('long', '2026-11-26T09:00:00Z', '2026-11-26T12:00:00Z');
  const early = event('early', '2026-11-26T09:30:00Z', '2026-11-26T10:00:00Z');
  const later = event('later', '2026-11-26T10:30:00Z', '2026-11-26T11:00:00Z');
  const touching = event('touching', '2026-11-26T12:00:00Z', '2026-11-26T12:30:00Z');
  const skipped = { ...event('skipped', long.start, long.end), skipped: true };
  const allDay = event('all-day', '2026-11-25T23:00:00Z', '2026-11-26T23:00:00Z', true);
  const zero = event('zero', '2026-11-26T09:45:00Z', '2026-11-26T09:45:00Z');
  assert.deepEqual(meetingOverlaps([touching, later, skipped, early, allDay, long, zero]), [['long', 'early'], ['long', 'later']]);
  assert.deepEqual(meetingOverlaps([early, later]), []);
  const sameStart = event('same-start', early.start, early.end);
  assert.deepEqual(meetingOverlaps([sameStart, early]), [['early', 'same-start']]);
});
