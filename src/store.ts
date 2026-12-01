import { combineReducers, configureStore, createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import { FLUSH, PAUSE, PERSIST, PURGE, REGISTER, REHYDRATE, persistReducer, persistStore } from 'redux-persist';
import storage from 'redux-persist/lib/storage';
import { useDispatch, useSelector } from 'react-redux';
import { dayRange } from './calendar';
import type { CalendarSnapshot, NewLocalEvent, SyncResult } from './types';
import { recordSyncResult } from './syncNotifications';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Unable to read the local calendar.');
  return result;
}
export const loadCalendar = createAsyncThunk('calendar/load', async (day: string) => {
  const range = dayRange(day);
  return { day, snapshot: await request<CalendarSnapshot>(`/api/calendar?${new URLSearchParams(range)}`) };
});
export const syncCalendar = createAsyncThunk<SyncResult, void, { rejectValue: SyncResult }>('calendar/sync', async (_, { rejectWithValue }) => {
  const response = await fetch('/api/sync', { method: 'POST' });
  const result = await response.json();
  if (!response.ok) {
    if (result.syncResult) return rejectWithValue(result.syncResult);
    throw new Error(result.error ?? 'Unable to sync the calendar.');
  }
  return result.syncResult;
});
export const setMeetingSkipped = createAsyncThunk('calendar/skip', async (value: { id: string; scope: 'meeting' | 'series'; skipped: boolean }) => {
  await request('/api/skip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...value, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
});
export const createLocalEvent = createAsyncThunk('calendar/createLocal', async (value: NewLocalEvent) => request<{ event: { id: string } }>('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) }));
const preferences = createSlice({
  name: 'preferences',
  initialState: { calendarId: '', showSkipped: false },
  reducers: {
    setCalendarId(state, action: PayloadAction<string>) { state.calendarId = action.payload; },
    setShowSkipped(state, action: PayloadAction<boolean>) { state.showSkipped = action.payload; },
  },
});
const calendar = createSlice({
  name: 'calendar',
  initialState: { snapshot: null as CalendarSnapshot | null, day: '', loading: false, syncing: false, error: null as string | null, requestId: '', lastSyncResultId: '', notification: null as SyncResult | null },
  reducers: { dismissSyncNotification(state) { state.notification = null; } },
  extraReducers: builder => {
    builder.addCase(loadCalendar.pending, (state, action) => { state.loading = true; state.requestId = action.meta.requestId; });
    builder.addCase(loadCalendar.fulfilled, (state, action) => {
      if (state.requestId !== action.meta.requestId) return;
      state.snapshot = action.payload.snapshot; state.day = action.payload.day; state.loading = false; state.error = action.payload.snapshot.error;
      // Polling updates the last-sync timestamp silently; only manual sync actions publish a toast.
    });
    builder.addCase(loadCalendar.rejected, (state, action) => {
      if (state.requestId !== action.meta.requestId) return;
      state.loading = false; state.error = action.error.message ?? 'Calendar unavailable.';
    });
    builder.addCase(syncCalendar.pending, state => { state.syncing = true; state.error = null; });
    builder.addCase(syncCalendar.fulfilled, (state, action) => { state.syncing = false; recordSyncResult(state, action.payload); });
    builder.addCase(syncCalendar.rejected, (state, action) => {
      state.syncing = false;
      state.error = action.payload?.error ?? action.error.message ?? 'Sync failed.';
      recordSyncResult(state, action.payload ?? { id: action.meta.requestId, success: false, completedAt: new Date().toISOString(), error: state.error });
    });
  },
});
export const { setCalendarId, setShowSkipped } = preferences.actions;
export const { dismissSyncNotification } = calendar.actions;
const reducer = combineReducers({ preferences: persistReducer({ key: 'dayline-preferences', version: 1, storage }, preferences.reducer), calendar: calendar.reducer });
export const store = configureStore({ reducer, middleware: getDefault => getDefault({ serializableCheck: { ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER] } }) });
export const persistor = persistStore(store);
export type RootState = ReturnType<typeof store.getState>;
export const useAppDispatch = useDispatch.withTypes<typeof store.dispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
