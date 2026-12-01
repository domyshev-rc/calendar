export function clockTime(value, timeZone) {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
}

export function skipRule(event, timeZone) {
  if (event.source === 'local' && event.seriesId) return { seriesId: event.seriesId };
  return {
    calendarId: event.calendarId,
    title: event.title,
    allDay: Boolean(event.allDay),
    start: event.allDay ? '' : clockTime(event.start, timeZone),
    end: event.allDay ? '' : clockTime(event.end, timeZone),
    timeZone,
  };
}

export function matchesSkipRule(event, rule) {
  if (rule.seriesId) return event.source === 'local' && event.seriesId === rule.seriesId;
  return JSON.stringify(skipRule(event, rule.timeZone)) === JSON.stringify(rule);
}
