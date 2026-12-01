import { useEffect, useId, useRef, useState } from 'react';
import { Alert, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Select, Skeleton, Snackbar, Switch, TextField, Tooltip } from '@mui/material';
import { ArrowBackRounded, ArrowForwardRounded, CalendarMonthRounded, CloseRounded, LocationOnOutlined, SearchRounded, SyncRounded, TuneRounded, VideocamOutlined, AccessTimeRounded, PeopleOutlineRounded, SkipNextRounded, FastForwardRounded, ReplayRounded, SettingsBackupRestoreRounded, MoreVertRounded, AddRounded } from '@mui/icons-material';
import { dateKey, dayRange, formatCountdown, meetingMinutes, meetingOverlaps, meetingsForDay, meetingStatus, nextMeetingToday, shiftDay, weekOfMonth } from './calendar';
import { dismissSyncNotification, loadCalendar, setCalendarId, setMeetingSkipped, setShowSkipped, syncCalendar, useAppDispatch, useAppSelector } from './store';
import type { Meeting } from './types';
import { syncMessage } from './syncNotifications';
import CreateEventDialog from './CreateEventDialog';
import OverlapConnections from './OverlapConnections';

const time = (value: string | number) => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const shortDuration = (minutes: number) => minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? `${minutes % 60}m` : ''}`;
const safeLink = (url: string) => { try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; } };

function DurationLabel({ minutes }: { minutes: number }) {
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
  const remainder = String(minutes % 60).padStart(2, '0');
  return <>{hours}<span className="duration-hour-unit">h</span>{remainder}m</>;
}

function MeetingTile({ meeting, now, onOpen, onSkip, saving, overlapping }: { meeting: Meeting; overlapping: boolean; now: number; onOpen: () => void; onSkip: (scope: 'meeting' | 'series', skipped: boolean) => void; saving: boolean }) {
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const menuId = useId();
  function chooseAction(scope: 'meeting' | 'series', skipped: boolean) {
    setMenuAnchor(null);
    onSkip(scope, skipped);
  }
  const status = meetingStatus(meeting, now);
  const isLive = status === 'live' && !meeting.allDay && !meeting.skipped;
  const duration = Math.max(0, Math.round((Date.parse(meeting.end) - Date.parse(meeting.start)) / 60_000));
  return <article data-meeting-id={meeting.id} className={`meeting-tile ${overlapping ? 'overlapping' : ''} ${status} ${isLive ? 'is-live' : ''} ${meeting.skipped ? 'skipped' : ''}`}><button type="button" className="tile-details-hitarea" onClick={onOpen} aria-label={`${meeting.title}, ${meeting.allDay ? 'all day' : `${time(meeting.start)} to ${time(meeting.end)}`}${meeting.skipped ? ', skipped' : ''}${overlapping ? ', overlaps another event' : ''}, open details`}/>
    <div className="tile-top"><div className="tile-schedule"><span className="tile-time">{meeting.allDay ? 'All day' : time(meeting.start)}</span>{!meeting.allDay && <span className="tile-range">→ {time(meeting.end)} ({shortDuration(duration)})</span>}</div></div>
    <div className="tile-body"><span className="tile-label">{meeting.skipped ? 'SKIPPED' : isLive ? <><span className="live-dot"/> HAPPENING NOW</> : status === 'past' ? 'COMPLETED' : meeting.allDay ? 'ON YOUR CALENDAR' : 'UPCOMING'}{meeting.source === 'exchange' && <><span className="source-dot" aria-hidden="true"/><span className="tile-source">exchange</span></>}</span><h3>{meeting.title}</h3></div>
    <div className="tile-actions tile-menu-trigger"><Tooltip placement="top" title="Meeting actions"><span><IconButton id={menuId} className="tile-action" aria-label="Meeting actions" aria-haspopup="menu" aria-expanded={menuAnchor ? true : undefined} aria-controls={menuAnchor ? `${menuId}-menu` : undefined} disabled={saving} onClick={event => setMenuAnchor(event.currentTarget)}><MoreVertRounded/></IconButton></span></Tooltip></div>
    <Menu id={`${menuId}-menu`} anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }} slotProps={{ list: { 'aria-labelledby': menuId }, paper: { sx: { minWidth: 200, mt: 2, overflow: 'visible', border: 1, borderColor: 'divider', boxShadow: 3, '&::before': { content: '""', position: 'absolute', top: -5, right: 10, width: 10, height: 10, bgcolor: 'background.paper', transform: 'rotate(45deg)', borderTop: 1, borderLeft: 1, borderColor: 'divider' } } } }}>
      <MenuItem disabled={saving} onClick={() => chooseAction('meeting', !meeting.skipped)}><ListItemIcon>{meeting.skipped ? <ReplayRounded fontSize="small"/> : <SkipNextRounded fontSize="small"/>}</ListItemIcon><ListItemText>{meeting.skipped ? 'Restore meeting' : 'Skip meeting'}</ListItemText></MenuItem>
      <MenuItem disabled={saving} onClick={() => chooseAction('series', !meeting.seriesSkipped)}><ListItemIcon>{meeting.seriesSkipped ? <SettingsBackupRestoreRounded fontSize="small"/> : <FastForwardRounded fontSize="small"/>}</ListItemIcon><ListItemText>{meeting.seriesSkipped ? 'Restore series' : 'Skip series'}</ListItemText></MenuItem>
    </Menu>
    {meeting.allDay && <div className="tile-footer"><span className="duration">All-day event</span></div>}
    {isLive && <div className="tile-progress"><span style={{ width: `${Math.min(100, Math.max(0, (now - Date.parse(meeting.start)) / (Date.parse(meeting.end) - Date.parse(meeting.start)) * 100))}%` }}/></div>}
  </article>;
}

export default function App() {
  const dispatch = useAppDispatch();
  const { snapshot, day: loadedDay, loading, syncing: manualSyncing, error, notification } = useAppSelector(state => state.calendar);
  const { calendarId: preferredCalendar, showSkipped } = useAppSelector(state => state.preferences);
  const [now, setNow] = useState(Date.now());
  const [day, setDay] = useState(dateKey(new Date()));
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Meeting | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'single' | 'recurring' | null>(null);
  const [skipSaving, setSkipSaving] = useState(false);
  const [skipError, setSkipError] = useState<string | null>(null);
  const meetingGrid = useRef<HTMLDivElement>(null);
  const lastToday = useRef(dateKey(new Date()));
  const today = dateKey(new Date(now));
  const calendars = snapshot?.calendars ?? [];
  const effectiveCalendar = calendars.some(calendar => calendar.id === preferredCalendar) ? preferredCalendar : (calendars.find(calendar => calendar.title.toLowerCase() === 'calendar') ?? calendars[0])?.id ?? '';
  const events = loadedDay === day ? meetingsForDay(snapshot?.events ?? [], day, effectiveCalendar) : [];
  const activeEvents = events.filter(event => !event.skipped);
  const visibleEvents = meetingsForDay(showSkipped ? events : activeEvents, day, effectiveCalendar, search);
  const overlapPairs = meetingOverlaps(activeEvents);
  const overlappingIds = new Set(overlapPairs.flat());
  const busy = manualSyncing || Boolean(snapshot?.syncing);
  const upcoming = nextMeetingToday(activeEvents, now);
  const date = new Date(`${day}T12:00:00`);
  const mondayOffset = (date.getDay() + 6) % 7;
  const week = Array.from({ length: 7 }, (_, index) => shiftDay(day, index - mondayOffset));
  const { start, end } = dayRange(day);
  const outsideWindow = events.length === 0 && snapshot?.windowStart && snapshot.windowEnd && (Date.parse(start) < Date.parse(snapshot.windowStart) || Date.parse(end) > Date.parse(snapshot.windowEnd));

  useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(tick); }, []);
  useEffect(() => {
    if (today !== lastToday.current) { const previousToday = lastToday.current; setDay(previous => previous === previousToday ? today : previous); lastToday.current = today; }
  }, [today]);
  useEffect(() => {
    void dispatch(loadCalendar(day));
    const poll = window.setInterval(() => { void dispatch(loadCalendar(day)); }, 5000);
    return () => clearInterval(poll);
  }, [day, dispatch]);

  const notificationId = notification?.id;
  const notificationSucceeded = notification?.success;
  useEffect(() => {
    if (!notificationId) return;
    // Snackbar pauses its own timer on hover and window blur; sync results must expire regardless.
    const timeout = window.setTimeout(() => dispatch(dismissSyncNotification()), notificationSucceeded ? 4500 : 8000);
    return () => window.clearTimeout(timeout);
  }, [notificationId, notificationSucceeded, dispatch]);

  async function refresh() {
    await dispatch(syncCalendar());
    await dispatch(loadCalendar(day));
  }

  async function changeSkip(scope: 'meeting' | 'series', skipped: boolean, meeting = selected) {
    if (!meeting || skipSaving) return;
    const id = meeting.id;
    setSkipSaving(true);
    setSkipError(null);
    try {
      await dispatch(setMeetingSkipped({ id, scope, skipped })).unwrap();
      const result = await dispatch(loadCalendar(day)).unwrap();
      setSelected(current => current?.id === id ? result.snapshot.events.find(event => event.id === id) ?? null : current);
    } catch (error) {
      setSkipError(error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'Unable to save the skip preference.');
    } finally { setSkipSaving(false); }
  }

  return <div className={`app-shell${upcoming && day === today ? ' has-next-up' : ''}`}>
    <header className="topbar">
      <a className="brand" href="/" aria-label="Bestday home"><span className="brand-mark" aria-hidden="true"><span><i/><i/><i/><i/></span></span><span className="brand-wordmark"><span>bestday<span className="brand-period">.</span></span><span className="brand-prefix">today is the</span></span></a>
      <div className="topbar-right"><Button className="sync-button" aria-label={busy ? 'Syncing calendar' : 'Sync calendar'} color="inherit" startIcon={busy ? <CircularProgress size={16} color="inherit"/> : <SyncRounded/>} onClick={() => { void refresh(); }} disabled={busy}><span className="sync-button-label"><span className="sync-button-timestamp" title={Intl.DateTimeFormat().resolvedOptions().timeZone}>{snapshot?.syncedAt ? <><strong>Last sync:</strong> {new Date(snapshot.syncedAt).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</> : 'Not synced yet'}</span></span></Button><Tooltip title="Calendar settings"><IconButton aria-label="Calendar settings" onClick={() => setSettingsOpen(true)}><TuneRounded/></IconButton></Tooltip></div>
    </header>

    <main>


      <section className="week-panel" aria-label="Choose a day">
        <div className="week-month"><span>{date.toLocaleDateString('en-GB', { month: 'long' })}</span><span>{date.getFullYear()}</span><div className="week-controls"><IconButton aria-label="Previous week" onClick={() => setDay(shiftDay(day, -7))}><ArrowBackRounded/></IconButton><span className="week-number">week {weekOfMonth(day)}</span><IconButton aria-label="Next week" onClick={() => setDay(shiftDay(day, 7))}><ArrowForwardRounded/></IconButton></div></div>
        <div className="week-days">{week.map(key => { const item = new Date(`${key}T12:00:00`); return <button key={key} className={`day-button ${key === day ? 'selected' : ''} ${key === today ? 'is-today' : ''}`} onClick={() => setDay(key)} aria-label={item.toLocaleDateString('en-GB', { dateStyle: 'full' })} aria-pressed={key === day}><span>{item.toLocaleDateString('en-GB', { weekday: 'short' })}</span><strong>{item.getDate()}</strong><span className="today-marker"/></button>; })}</div>
        <div className="today-control"><Button variant="outlined" color="inherit" onClick={() => setDay(today)}>Today</Button><span>{time(now)}</span></div>
      </section>

      <section className="meetings-section" aria-label="Daily meetings">
        <div className="section-toolbar"><div className="meeting-tools"><div className="meeting-filter"><Tooltip placement="top" arrow title={Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ')}><span className="overview-date" tabIndex={0}><CalendarMonthRounded/>{date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span></Tooltip></div><div className="day-stats stats-tile"><div><span className="stat-value">{activeEvents.length.toString().padStart(2, '0')}</span><span className="stat-label">events</span></div><span className="stat-divider"/><div><span className="stat-value"><DurationLabel minutes={meetingMinutes(activeEvents)}/></span><span className="stat-label">scheduled</span></div></div></div></div>
        <div className="section-subtitle"><div className="create-event-actions"><Tooltip placement="top" arrow title="Create event"><IconButton className="create-event-button" aria-label="Create event" onClick={() => setCreateMode('single')}><AddRounded/></IconButton></Tooltip><Tooltip placement="top" arrow title="Create recurring event"><IconButton className="create-event-button" aria-label="Create recurring event" onClick={() => setCreateMode('recurring')}><span className="double-plus" aria-hidden="true"><AddRounded/><AddRounded/></span></IconButton></Tooltip></div><div className="search-field"><SearchRounded/><input aria-label="Search meetings by title or start time" placeholder="Find a meeting…" value={search} onChange={event => setSearch(event.target.value)}/>{search && <IconButton aria-label="Clear search" onClick={() => setSearch('')}><CloseRounded/></IconButton>}</div><FormControlLabel className="skip-toggle" control={<Switch size="small" checked={Boolean(showSkipped)} onChange={(_, checked) => dispatch(setShowSkipped(checked))}/>} label="Show skipped"/></div>

        {(error || snapshot?.error) && <Alert severity="warning" className="status-alert" action={<Button color="inherit" size="small" onClick={() => { void refresh(); }} disabled={busy}>Retry</Button>}>{error || snapshot?.error}</Alert>}
        {!selected && skipError && <Alert severity="error" className="status-alert" onClose={() => setSkipError(null)}>{skipError}</Alert>}
        {outsideWindow && <Alert severity="info" className="status-alert">This day is outside the local sync window. Select a day between {new Date(snapshot!.windowStart!).toLocaleDateString('en-GB')} and {new Date(Date.parse(snapshot!.windowEnd!) - 1).toLocaleDateString('en-GB')}.</Alert>}

        <div className="meeting-grid" ref={meetingGrid}>
          <OverlapConnections container={meetingGrid} pairs={overlapPairs} visibleIds={visibleEvents.map(event => event.id)}/>
          {loading && loadedDay !== day ? Array.from({ length: 4 }, (_, index) => <Skeleton key={index} variant="rounded" className="tile-skeleton"/>) : visibleEvents.map(meeting => <MeetingTile key={meeting.id} meeting={meeting} overlapping={overlappingIds.has(meeting.id)} now={now} saving={skipSaving} onSkip={(scope, skipped) => { void changeSkip(scope, skipped, meeting); }} onOpen={() => { setSkipError(null); setSelected(meeting); }}/>) }
        </div>
        {!(loading && loadedDay !== day) && visibleEvents.length === 0 && <div className="empty-state"><div className="empty-icon"><CalendarMonthRounded/></div><h3>{search ? 'No matching meetings.' : busy ? 'Bringing your day together.' : !snapshot?.syncedAt ? 'Your calendar starts here.' : 'A little breathing room.'}</h3><p>{search ? 'Try another meeting title or start time.' : busy ? 'Reading your Exchange calendar on this Mac…' : !snapshot?.syncedAt ? 'Sync your calendar and allow access when macOS asks.' : events.some(event => event.skipped) && !showSkipped ? 'Skipped meetings are hidden. Turn on Show skipped to view them.' : 'No meetings scheduled for this day.'}</p>{!search && !busy && !snapshot?.syncedAt && <Button variant="contained" onClick={() => { void refresh(); }}>Connect calendar</Button>}</div>}
        {upcoming && day === today && <aside className="next-up-bar" aria-label="Next meeting"><div className="next-up"><span className="next-up-label">NEXT UP</span><span className="next-up-time">{time(upcoming.start)}</span><strong>{upcoming.title}</strong><button type="button" className="next-up-countdown" title="View next meeting" onClick={() => setSelected(upcoming)} aria-label={`View next meeting, starts in ${formatCountdown(upcoming.start, now)}`}><AccessTimeRounded/>{formatCountdown(upcoming.start, now)}</button></div></aside>}
      </section>
    </main>

    <Snackbar key={notification?.id ?? 'sync-notification'} open={Boolean(notification)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} onClose={(_, reason) => { if (reason !== 'clickaway') dispatch(dismissSyncNotification()); }}>
      <Alert variant="filled" severity={notification?.success ? 'success' : 'error'} onClose={() => dispatch(dismissSyncNotification())} sx={{ width: '100%', maxWidth: 520 }}>{notification ? syncMessage(notification) : ''}</Alert>
    </Snackbar>

    {createMode && <CreateEventDialog mode={createMode} day={day} onClose={() => setCreateMode(null)} onCreated={createdDay => { setDay(createdDay); void dispatch(loadCalendar(createdDay)); }}/>}

    <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} maxWidth="sm" fullWidth>
      {selected && <><DialogTitle className="dialog-heading"><span>Meeting details</span><IconButton aria-label="Close meeting details" onClick={() => setSelected(null)}><CloseRounded/></IconButton></DialogTitle><DialogContent><span className="eyebrow">{new Date(selected.start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span><h2 className="detail-title">{selected.title}</h2>{selected.skipped && <Chip size="small" icon={<SkipNextRounded/>} label="Skipped" sx={{ mb: 2 }}/>}{skipError && <Alert severity="error" sx={{ mb: 2 }}>{skipError}</Alert>}<div className="detail-row"><AccessTimeRounded/>{selected.allDay ? 'All-day event' : `${time(selected.start)} – ${time(selected.end)} · ${shortDuration(Math.round((Date.parse(selected.end) - Date.parse(selected.start)) / 60_000))}`}</div>{selected.organizer && <div className="detail-row"><PeopleOutlineRounded/>Organized by {selected.organizer}</div>}{selected.attendeeCount > 0 && <div className="detail-row"><PeopleOutlineRounded/>{selected.attendeeCount} invited</div>}{selected.location && <div className="detail-row"><LocationOnOutlined/><span>{selected.location}</span></div>}<Chip size="small" label={selected.source === 'local' ? 'Local' : `${selected.source ?? 'exchange'} · ${selected.accountName ?? 'Exchange'}`} sx={{ mt: 2 }}/>{selected.recurrence && <Chip size="small" label={selected.recurrence === 'biweekly' ? 'Every 2 weeks' : selected.recurrence} sx={{ mt: 2, ml: 1 }}/>}</DialogContent><DialogActions className="meeting-dialog-actions" sx={{ px: 3, pb: 3 }}><Tooltip title="Only this occurrence"><span><Button color="inherit" startIcon={<SkipNextRounded/>} disabled={skipSaving} onClick={() => { void changeSkip('meeting', !selected.skipped); }}>{selected.skipped ? 'Restore meeting' : 'Skip meeting'}</Button></span></Tooltip><Tooltip title="Matches the title and start/end times in this calendar, including future imports"><span><Button color="inherit" disabled={skipSaving} onClick={() => { void changeSkip('series', !selected.seriesSkipped); }}>{selected.seriesSkipped ? 'Restore series' : 'Skip series'}</Button></span></Tooltip><Button color="inherit" onClick={() => setSelected(null)}>Close</Button>{!selected.skipped && safeLink(selected.joinUrl) && <Button variant="contained" href={safeLink(selected.joinUrl)!} target="_blank" rel="noopener noreferrer" startIcon={<VideocamOutlined/>}>Join meeting</Button>}</DialogActions></>}
    </Dialog>
    <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} maxWidth="xs" fullWidth><DialogTitle className="dialog-heading"><span>Calendar settings</span><IconButton aria-label="Close settings" onClick={() => setSettingsOpen(false)}><CloseRounded/></IconButton></DialogTitle><DialogContent><p className="settings-copy">Choose the Exchange calendar to display.</p><Select fullWidth displayEmpty value={effectiveCalendar} onChange={event => dispatch(setCalendarId(event.target.value))} inputProps={{ 'aria-label': 'Exchange calendar' }}>{calendars.length === 0 && <MenuItem value="">No Exchange calendars found</MenuItem>}{calendars.map(calendar => <MenuItem value={calendar.id} key={calendar.id}>{calendar.title} · {calendar.source}</MenuItem>)}</Select><TextField type="date" label="Go to date" fullWidth value={day} onChange={event => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setDay(event.target.value); }} sx={{ mt: 3 }} slotProps={{ inputLabel: { shrink: true } }}/><p className="settings-copy settings-note">Exchange is read through macOS Calendar every minute while this local application is running. Meetings are stored in a SQLite database on this Mac. Calendar events are never modified.</p></DialogContent><DialogActions sx={{ px: 3, pb: 2 }}><Button onClick={() => setSettingsOpen(false)}>Done</Button></DialogActions></Dialog>
  </div>;
}
