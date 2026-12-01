export function isAllowedCalendarOrigin(origin, profile = 'developer') {
  if (!origin) return true;
  const port = profile === 'agent' ? 4002 : 4001;
  const allowed = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  if (profile === 'developer') allowed.push('https://calendar.test');
  return allowed.includes(origin);
}
