import { Temporal } from '@js-temporal/polyfill';

export const frequencies = ['daily', 'weekly', 'biweekly', 'monthly'];

export function validateLocalEvent(value) {
  if (!value || typeof value.title !== 'string' || !value.title.trim() || value.title.length > 300) throw new Error('Enter an event title (up to 300 characters).');
  const start = Temporal.Instant.from(value.start);
  const end = Temporal.Instant.from(value.end);
  if (end.epochMilliseconds <= start.epochMilliseconds) throw new Error('The end must be after the start.');
  if (end.epochMilliseconds - start.epochMilliseconds > 31 * 86400000) throw new Error('Events can last up to 31 days.');
  start.toZonedDateTimeISO(value.timeZone);
  if (value.recurrence != null && !frequencies.includes(value.recurrence)) throw new Error('Choose a supported repeat frequency.');
  if (value.until) {
    const until = Temporal.PlainDate.from(value.until);
    if (!value.recurrence || Temporal.PlainDate.compare(until, start.toZonedDateTimeISO(value.timeZone).toPlainDate()) < 0) throw new Error('The repeat end date must be on or after the first event.');
  }
  if (value.joinUrl && (typeof value.joinUrl !== 'string' || !value.joinUrl.startsWith('https://'))) throw new Error('Meeting links must start with https://.');
  if (value.location != null && (typeof value.location !== 'string' || value.location.length > 1000)) throw new Error('Location must be at most 1000 characters.');
  return { title: value.title.trim(), start: start.toString(), end: end.toString(), timeZone: value.timeZone, recurrence: value.recurrence ?? null, until: value.until || null, location: value.location?.trim() ?? '', joinUrl: value.joinUrl?.trim() ?? '' };
}

export function expandLocalEvent(definition, from, to) {
  const lower = Date.parse(from);
  const upper = Date.parse(to);
  const duration = Date.parse(definition.end) - Date.parse(definition.start);
  const anchor = Temporal.Instant.from(definition.start).toZonedDateTimeISO(definition.timeZone);
  const endDate = definition.until ? Temporal.PlainDate.from(definition.until) : null;
  const everyDays = { daily: 1, weekly: 7, biweekly: 14 }[definition.recurrence];
  const near = Temporal.Instant.fromEpochMilliseconds(lower - duration).toZonedDateTimeISO(definition.timeZone);
  let index = 0;
  if (definition.recurrence === 'monthly') index = Math.max(0, (near.year - anchor.year) * 12 + near.month - anchor.month - 1);
  else if (everyDays) index = Math.max(0, Math.floor(anchor.toPlainDate().until(near.toPlainDate(), { largestUnit: 'days' }).days / everyDays) - 1);
  const events = [];
  for (let steps = 0; steps < 10000; steps++, index++) {
    let start;
    try {
      start = definition.recurrence === 'monthly' ? anchor.add({ months: index }, { overflow: 'reject' }) : everyDays ? anchor.add({ days: index * everyDays }) : anchor;
    } catch {
      // A monthly event on the 31st skips months without that date.
      continue;
    }
    if (start.epochMilliseconds >= upper || (endDate && Temporal.PlainDate.compare(start.toPlainDate(), endDate) > 0)) break;
    const end = Temporal.Instant.fromEpochMilliseconds(start.epochMilliseconds + duration);
    if (end.epochMilliseconds > lower) events.push({
      ...definition,
      id: definition.recurrence ? `${definition.id}@${start.toInstant().toString()}` : definition.id,
      seriesId: definition.recurrence ? definition.id : undefined,
      start: start.toInstant().toString(), end: end.toString(),
      calendarId: 'local', source: 'local', accountName: 'Local', allDay: false,
      organizer: '', attendeeCount: 0,
    });
    if (!definition.recurrence) break;
  }
  return events;
}
