import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, TextField } from '@mui/material';
import { CloseRounded } from '@mui/icons-material';
import { dateKey } from './calendar';
import { createLocalEvent, useAppDispatch } from './store';
import type { NewLocalEvent } from './types';

function localDateTime(date: Date) {
  return `${dateKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export default function CreateEventDialog({ mode, day, onClose, onCreated }: { mode: 'single' | 'recurring'; day: string; onClose: () => void; onCreated: (day: string) => void }) {
  const dispatch = useAppDispatch();
  const formId = useId();
  const initial = day === dateKey(new Date()) ? new Date(Math.ceil(Date.now() / 900000) * 900000) : new Date(`${day}T09:00:00`);
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(localDateTime(initial));
  const [end, setEnd] = useState(localDateTime(new Date(initial.getTime() + 1800000)));
  const [frequency, setFrequency] = useState<NonNullable<NewLocalEvent['recurrence']>>('weekly');
  const [until, setUntil] = useState('');
  const [location, setLocation] = useState('');
  const [joinUrl, setJoinUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      if (new Date(end).getTime() <= new Date(start).getTime()) throw new Error('The end must be after the start.');
      await dispatch(createLocalEvent({ title, start: new Date(start).toISOString(), end: new Date(end).toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, recurrence: mode === 'recurring' ? frequency : null, until: mode === 'recurring' ? until || null : null, location, joinUrl })).unwrap();
      onCreated(dateKey(new Date(start)));
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : (error as { message?: string })?.message ?? 'Unable to create the event.');
      setSaving(false);
    }
  }

  return <Dialog open onClose={() => { if (!saving) onClose(); }} maxWidth="sm" fullWidth>
    <DialogTitle className="dialog-heading"><span>{mode === 'recurring' ? 'Create recurring event' : 'Create event'}</span><IconButton aria-label="Close create event" disabled={saving} onClick={onClose}><CloseRounded/></IconButton></DialogTitle>
    <DialogContent>
      <form id={formId} onSubmit={event => { void submit(event); }} className="create-event-form">
        {error && <Alert severity="error">{error}</Alert>}
        <TextField autoFocus required fullWidth label="Title" value={title} onChange={event => setTitle(event.target.value)} slotProps={{ htmlInput: { maxLength: 300 } }}/>
        <div className="event-form-times"><TextField required type="datetime-local" label="Starts" value={start} onChange={event => setStart(event.target.value)} slotProps={{ inputLabel: { shrink: true } }}/><TextField required type="datetime-local" label="Ends" value={end} onChange={event => setEnd(event.target.value)} slotProps={{ inputLabel: { shrink: true } }}/></div>
        {mode === 'recurring' && <><TextField select fullWidth label="Repeats" value={frequency} onChange={event => setFrequency(event.target.value as typeof frequency)} helperText={frequency === 'monthly' ? 'Same day each month. Months without that date are skipped.' : undefined}><MenuItem value="daily">Daily</MenuItem><MenuItem value="weekly">Weekly</MenuItem><MenuItem value="biweekly">Every 2 weeks</MenuItem><MenuItem value="monthly">Monthly</MenuItem></TextField><TextField type="date" fullWidth label="Repeat until (optional)" value={until} onChange={event => setUntil(event.target.value)} helperText="Leave empty to repeat without an end date." slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: start.slice(0, 10) } }}/></>}
        <TextField fullWidth label="Location (optional)" value={location} onChange={event => setLocation(event.target.value)} slotProps={{ htmlInput: { maxLength: 1000 } }}/>
        <TextField fullWidth type="url" label="Meeting link (optional)" placeholder="https://…" value={joinUrl} onChange={event => setJoinUrl(event.target.value)}/>
        <p className="event-form-note">Local event · {Intl.DateTimeFormat().resolvedOptions().timeZone}. Saved only in Bestday.</p>
      </form>
    </DialogContent>
    <DialogActions sx={{ px: 3, pb: 3 }}><Button color="inherit" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" form={formId} variant="contained" disabled={saving}>{saving ? 'Creating…' : 'Create event'}</Button></DialogActions>
  </Dialog>;
}
