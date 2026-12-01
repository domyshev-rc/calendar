# Dayline

A local daily meeting dashboard built with React, Material UI, Redux Toolkit,
Redux Persist, TypeScript, and Vite. A small Swift EventKit bridge reads the
Exchange account already connected to macOS Calendar. Node's built-in SQLite
stores a local copy of the meetings.

## Requirements

- macOS 14 or later, Xcode Command Line Tools, and Node.js 24 or later.
- An Exchange account connected in macOS Calendar.
- Full Calendar access for **Dayline Calendar Bridge**, requested on the first sync.
  macOS calls this full access even though the bridge only reads events.

## Run

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:4001. The startup script compiles and signs the local bridge
when its source changes. Approve its Calendar permission prompt when requested.

The agreed application range is **4001–4009**. Developer UI and its same-origin API
use **4001**; the isolated agent profile uses **4002** through `npm run dev:agent`.
The remaining ports are unused. Ports are strict: an occupied port causes startup
to fail rather than silently move.

The local Mode Runner entry **Calendar → Local** runs `npm run dev` from this
checkout and uses its existing `.local/developer/calendar.sqlite` database and
account mapping. The agreed HTTPS address is **https://calendar.test**, routed
through the local Caddy proxy to port 4001. Mode Runner displays that HTTPS URL.
The proxy must be running, its local CA must be trusted, and `calendar.test` must
resolve to `127.0.0.1`. Host-specific Mode Runner, Caddy, and hosts configuration
stays outside this public repository. API writes accept this exact HTTPS origin
and the developer loopback origins; the agent profile remains isolated.

## Calendar behavior

- The initial view starts at 00:00 today in the browser's local time zone.
- Meetings overlap the selected local day; completed meetings remain visible.
- All-day events appear first; other meetings are ordered by start time.
- Tiles keep a 1:1 aspect ratio and wrap left to right using CSS Grid.
- Regular tiles share a pale gray-pistachio background. Timed events that overlap
  are pink and connected by red double-headed arrows, including across wrapped
  rows. Conflicts are computed before the search filter; connectors are shown only
  when both events are visible. Skipped and all-day events are excluded from
  conflicts, and skipped tile styling is preserved. Events ending exactly when
  another starts are not treated as overlapping.
- Calendar selection and skipped-event visibility persist in browser storage using Redux Persist.
- In the developer profile, the server reads EventKit on startup and once per minute.
  The browser refreshes its database view every five seconds. Manual sync is available.
- A completed manual sync shows a toast with only added, updated, and deleted event
  counts, or No changes when the snapshot is unchanged, or the failure reason.
  Automatic sync and database polling stay silent. The sync
  button shows the last successful sync date and time for both manual and automatic
  sync in the browser's local time zone; a failed attempt does not change it.
- The sync window covers seven days before today through 31 days after today.
  Events removed or moved out of this window disappear on the next successful import.
- The selected calendar defaults to the Exchange calendar named `Calendar` when present.
  Use Calendar settings to select another Exchange calendar.
- Local midnight switches the Today view to the new day. A deliberately selected
  historical or future day stays selected.
- Meeting links are extracted from event metadata for recognized conferencing domains.
  Opening a meeting tile shows its details and a Join button when a link is available.
- Meeting details include Skip meeting / Restore meeting and Skip series / Restore
  series. Series matching uses the exact title, start and end clock times, all-day
  status, and calendar. The rule keeps the time zone used when it was created, so
  daylight saving changes do not shift the intended local meeting time. It also
  applies to matching events imported in the future. Individual occurrences can
  be restored while the rest of the series stays skipped.
- The plus button to the left of search creates a local one-off event. The double
  plus creates a recurring event: daily, weekly, every two weeks, or monthly, with
  an optional inclusive repeat-until date. Local events stay visible alongside the
  selected Exchange calendar and are never sent to Exchange. Recurring events keep
  their local start time across daylight saving transitions. Monthly events on a
  missing date (for example February 31) skip that month.
- Local definitions are stored separately in `local_events`, so an Exchange import
  cannot remove them. Each generated occurrence can be skipped independently; a
  local-series skip uses its stable series ID.
- Imported events store `source: exchange` and `accountName`; old rows are backfilled
  on database opening. The ignored `.local/developer/accounts.json` maps imported
  calendar IDs to account names. Existing calendars are mapped to the configured
  Office 365 account; additional accounts should be added to this mapping. Without
  a mapping, the account label defaults to Exchange. Local events store `source:
  local`. Cards display `STATUS • exchange` only for imports; meeting details also
  show the account name.
- Each tile has a three-dot menu in the upper-right corner with labeled icons
  for Skip meeting and Skip series. Skipped items show restore actions instead.
  Opening the menu does not open the meeting details.
- Skipped meetings are hidden by default. Show skipped is saved with the other
  interface preferences. Visible skipped tiles use pale gray, a dashed border,
  a crossed-out title, and an explicit SKIPPED label. Skipped events do not count
  toward planned or completed meetings, occupied time, or the next meeting.
  Skip decisions live in separate SQLite tables and survive calendar reimports.

## Data and runtime

The developer database is `.local/developer/calendar.sqlite`; agent data is kept
separately at `.local/agent/calendar.sqlite`. The agent profile does not automatically
read real calendars. Snapshot reconciliation is transactional; a failed import
preserves the previous successful data. Temporary exports are deleted after import.
The bridge never creates, updates, or deletes calendar events. There are no OAuth
tokens or passwords in this project. `.local/` is excluded from Git.

The server and database stay on loopback on this Mac. Synchronization requires
the server to keep running and macOS Calendar to receive upstream Exchange updates.
This is a local development application, not a cloud deployment or a background
login service. `npm run build` checks and bundles the frontend; the static `dist/`
directory alone does not provide the native calendar API.

## Verification

```sh
npm test
npm run build
```

Tests cover local-day boundaries, daylight saving transitions, chronological
ordering, overlapping durations, idempotent synchronization, rescheduling,
deletion, and transaction rollback. A live Exchange create/move/delete check
still requires a disposable event created in Outlook.
