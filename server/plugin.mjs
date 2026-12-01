import { mkdirSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { openCalendarDatabase } from './database.mjs';
import { isAllowedCalendarOrigin } from './origins.mjs';

const execute = promisify(execFile);

export function calendarApi() {
  return {
    name: 'dayline-local-calendar',
    configureServer(server) {
      const profile = process.env.CALENDAR_PROFILE === 'agent' ? 'agent' : 'developer';
      const directory = resolve('.local', profile);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const dbPath = join(directory, 'calendar.sqlite');
      let accountNames = {};
      try { accountNames = JSON.parse(readFileSync(join(directory, 'accounts.json'), 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const db = openCalendarDatabase(dbPath, { accountNames });
      chmodSync(dbPath, 0o600);
      let syncing = null;
      let lastError = null;
      let lastSyncResult = null;
      let stopped = false;
      let timer;

      function sync() {
        if (syncing) return syncing;
        syncing = (async () => {
          const output = join(directory, `snapshot-${randomUUID()}.json`);
          try {
            const start = new Date();
            start.setHours(0, 0, 0, 0);
            start.setDate(start.getDate() - 7);
            const end = new Date(start);
            end.setDate(end.getDate() + 39);
            await execute('/usr/bin/open', ['-n', '-W', resolve('.local/CalendarBridge.app'), '--args', output, start.toISOString().replace(/\.\d{3}Z$/, 'Z'), end.toISOString().replace(/\.\d{3}Z$/, 'Z')], { timeout: 75_000 });
            const snapshot = JSON.parse(readFileSync(output, 'utf8'));
            if (snapshot.error) throw new Error(snapshot.error);
            if (stopped) return;
            const changes = db.replaceSnapshot(snapshot);
            lastError = null;
            lastSyncResult = { id: randomUUID(), success: true, changes, completedAt: snapshot.syncedAt, error: null };
          } catch (error) {
            lastError = error.killed ? 'Calendar access timed out. Check the macOS permission prompt and try again.' : error.message;
            lastSyncResult = { id: randomUUID(), success: false, completedAt: new Date().toISOString(), error: lastError };
            throw new Error(lastError);
          } finally {
            rmSync(output, { force: true });
            syncing = null;
          }
        })();
        return syncing;
      }

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (!url.pathname.startsWith('/api/')) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        const send = (code, value) => { res.statusCode = code; res.end(JSON.stringify(value)); };
        // Reject cross-origin writes and browser fetches from unrelated sites.
        if (!isAllowedCalendarOrigin(req.headers.origin, profile)) return send(403, { error: 'Only this local application may access the calendar API.' });
        try {
          if (url.pathname === '/api/events' && req.method === 'POST') {
            let body = '';
            for await (const chunk of req) {
              body += chunk;
              if (Buffer.byteLength(body) > 16384) return send(413, { error: 'Request is too large.' });
            }
            try {
              const event = db.createLocalEvent(JSON.parse(body));
              return send(201, { event });
            } catch (error) { return send(400, { error: error.message }); }
          }
          if (url.pathname === '/api/skip' && req.method === 'POST') {
            let body = '';
            for await (const chunk of req) {
              body += chunk;
              if (Buffer.byteLength(body) > 8192) return send(413, { error: 'Request is too large.' });
            }
            let value;
            try { value = JSON.parse(body); } catch { return send(400, { error: 'Invalid JSON request.' }); }
            if (!value || typeof value.id !== 'string' || !['meeting', 'series'].includes(value.scope) || typeof value.skipped !== 'boolean' || typeof value.timeZone !== 'string') return send(400, { error: 'Invalid skip request.' });
            try { new Intl.DateTimeFormat('en-GB', { timeZone: value.timeZone }); } catch { return send(400, { error: 'Invalid time zone.' }); }
            db.setSkipped(value.id, value.scope, value.skipped, value.timeZone);
            return send(200, { ok: true });
          }
          if (url.pathname === '/api/sync' && req.method === 'POST') {
            try {
              await sync();
              return send(200, { ok: true, syncResult: lastSyncResult });
            } catch {
              return send(500, { error: lastError, syncResult: lastSyncResult });
            }
          }
          if (url.pathname === '/api/calendar' && req.method === 'GET') {
            const from = url.searchParams.get('start');
            const to = url.searchParams.get('end');
            if (!from || !to || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || from >= to || Date.parse(to) - Date.parse(from) > 172_800_000) return send(400, { error: 'Provide a valid day range.' });
            return send(200, { ...db.read(new Date(from).toISOString().replace(/\.\d{3}Z$/, 'Z'), new Date(to).toISOString().replace(/\.\d{3}Z$/, 'Z')), syncing: Boolean(syncing), error: lastError, syncResult: lastSyncResult });
          }
          return send(404, { error: 'Unknown calendar endpoint.' });
        } catch (error) { return send(500, { error: error.message }); }
      });

      server.httpServer?.once('listening', () => {
        // Agent verification uses its own database and imports only on explicit request.
        if (profile === 'developer') {
          void sync().catch(() => {});
          timer = setInterval(() => { void sync().catch(() => {}); }, 60_000);
        }
      });
      server.httpServer?.once('close', () => { stopped = true; clearInterval(timer); db.close(); });
    },
  };
}
