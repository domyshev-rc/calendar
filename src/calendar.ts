import type { Meeting } from './types.ts';

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function dayRange(key: string) {
  const [year, month, day] = key.split('-').map(Number);
  const start = new Date(year, month - 1, day);
  const end = new Date(year, month - 1, day + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}
export function shiftDay(key: string, offset: number): string {
  const date = new Date(`${key}T12:00:00`);
  date.setDate(date.getDate() + offset);
  return dateKey(date);
}
export function weekOfMonth(key: string): number {
  const date = new Date(`${key}T12:00:00`);
  const firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  return Math.floor((date.getDate() - 1 + mondayOffset) / 7) + 1;
}
function matchesSearch(event: Meeting, query: string): boolean {
  if (!query || event.title.toLocaleLowerCase().includes(query)) return true;
  if (event.allDay) return false;
  const date = new Date(event.start);
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  // Bare digits search hours, never the minute or the meeting's end time.
  if (/^\d{1,2}$/.test(query)) return hour.startsWith(query) || String(date.getHours()).startsWith(query);
  const clock = /^(\d{1,2})?:(\d{0,2})$/.exec(query);
  return Boolean(clock && (!clock[1] || Number(clock[1]) === date.getHours()) && minute.startsWith(clock[2]));
}
export function meetingsForDay(events: Meeting[], key: string, calendarId: string, search = '') {
  const { start, end } = dayRange(key);
  const query = search.toLocaleLowerCase().trim();
  return events.filter(event =>
    (!calendarId || event.calendarId === calendarId || event.source === 'local') &&
    Date.parse(event.start) < Date.parse(end) && Date.parse(event.end) > Date.parse(start) &&
    matchesSearch(event, query),
  ).sort((a, b) => Number(b.allDay) - Number(a.allDay) || Date.parse(a.start) - Date.parse(b.start) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}
export function meetingStatus(event: Meeting, now: number): 'past' | 'live' | 'upcoming' {
  return Date.parse(event.end) <= now ? 'past' : Date.parse(event.start) <= now ? 'live' : 'upcoming';
}
export function meetingOverlaps(events: Meeting[]): [string, string][] {
  const timed = events.filter(event => !event.skipped && !event.allDay && Date.parse(event.end) > Date.parse(event.start)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  const pairs: [string, string][] = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length && Date.parse(timed[j].start) < Date.parse(timed[i].end); j++) {
      pairs.push([timed[i].id, timed[j].id]);
    }
  }
  return pairs;
}
export function nextMeetingToday(events: Meeting[], now: number): Meeting | undefined {
  return meetingsForDay(events, dateKey(new Date(now)), '').find(event => !event.skipped && !event.allDay && Date.parse(event.start) > now);
}
export function formatCountdown(start: string, now: number): string {
  const seconds = Math.max(0, Math.ceil((Date.parse(start) - now) / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
}
export function meetingMinutes(events: Meeting[]) {
  const intervals = events.filter(event => !event.allDay).map(event => [Date.parse(event.start), Date.parse(event.end)]).sort((a, b) => a[0] - b[0]);
  let minutes = 0;
  let lastEnd = -Infinity;
  for (const [start, end] of intervals) { minutes += Math.max(0, end - Math.max(start, lastEnd)) / 60_000; lastEnd = Math.max(lastEnd, end); }
  return Math.round(minutes);
}
