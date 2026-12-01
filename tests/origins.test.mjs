import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedCalendarOrigin } from '../server/origins.mjs';

test('developer API accepts only its loopback origins and the configured HTTPS domain', () => {
  for (const origin of [undefined, 'http://127.0.0.1:4001', 'http://localhost:4001', 'https://calendar.test']) assert.equal(isAllowedCalendarOrigin(origin), true);
  for (const origin of ['null', 'https://calendar.test.evil.com', 'http://calendar.test', 'https://example.com', 'http://127.0.0.1:4002']) assert.equal(isAllowedCalendarOrigin(origin), false);
});

test('agent API remains separate from the calendar.test developer origin', () => {
  assert.equal(isAllowedCalendarOrigin('http://127.0.0.1:4002', 'agent'), true);
  assert.equal(isAllowedCalendarOrigin('https://calendar.test', 'agent'), false);
  assert.equal(isAllowedCalendarOrigin('http://localhost:4001', 'agent'), false);
});
