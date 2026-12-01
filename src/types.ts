export interface CalendarSource { id: string; title: string; source: string }
export interface SyncResult {
  id: string;
  success: boolean;
  completedAt: string;
  changes?: { added: number; updated: number; deleted: number };
  error: string | null;
}
export interface Meeting {
  id: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string;
  joinUrl: string;
  organizer: string;
  attendeeCount: number;
  skipped?: boolean;
  seriesSkipped?: boolean;
  source?: 'exchange' | 'local';
  accountName?: string;
  seriesId?: string;
  recurrence?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | null;
}
export interface NewLocalEvent {
  title: string;
  start: string;
  end: string;
  timeZone: string;
  recurrence: 'daily' | 'weekly' | 'biweekly' | 'monthly' | null;
  until: string | null;
  location: string;
  joinUrl: string;
}
export interface CalendarSnapshot {
  calendars: CalendarSource[];
  events: Meeting[];
  syncedAt: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  syncing: boolean;
  error: string | null;
  syncResult?: SyncResult | null;
}
