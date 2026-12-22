/* =========================================================================
 * 3Boxes HRMS — Meetings Module · derived meeting status engine
 * -------------------------------------------------------------------------
 * A meeting's EFFECTIVE status is derived on every render from the
 * company/tenant clock, never stored statically:
 *
 *   upcoming  — start time is still in the future
 *   ongoing   — the scheduled window contains "now"
 *   completed — attendance/completion was recorded (persisted status)
 *   missed    — the end time has passed and NO completion was recorded
 *   cancelled — the meeting was cancelled
 *
 * The clock comes from the SERVER (`serverNow` in /api/meetings/state),
 * computed in the tenant's own timezone, so every client — regardless of
 * the browser's locale/timezone — agrees on the phase. The browser clock
 * is only a fallback when the server value is unavailable (local mode).
 * ======================================================================= */
import type { Meeting } from './types';
import { toMin } from './utils';

export type MeetingPhase = 'upcoming' | 'ongoing' | 'completed' | 'missed' | 'cancelled';

/** A point-in-time in the COMPANY timezone: { date: 'YYYY-MM-DD', minutes: HH*60+MM }. */
export interface NowParts {
  date: string;
  minutes: number;
}

/** How many minutes before the scheduled start a Join button may appear. */
export const JOIN_WINDOW_MINUTES = 5;

export function nowPartsFromDate(d: Date): NowParts {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return { date: `${d.getFullYear()}-${m}-${day}`, minutes: toMin(`${hh}:${mm}`) };
}

/** UTC-getter twin of nowPartsFromDate. shiftNow composes the company wall
 * clock as a Date.UTC instant before reading it back — local getters there
 * would silently drift the clock by the browser's UTC offset. */
export function nowPartsFromUTCDate(d: Date): NowParts {
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return { date: `${d.getUTCFullYear()}-${m}-${day}`, minutes: toMin(`${hh}:${mm}`) };
}

export function browserNow(): NowParts {
  return nowPartsFromDate(new Date());
}

/** Advance a NowParts by elapsed milliseconds (keeps the company clock
 * ticking between server fetches without drifting back to the browser's
 * own timezone). */
export function shiftNow(now: NowParts, deltaMs: number): NowParts {
  if (!deltaMs) return now;
  const [y, m, d] = now.date.split('-').map(Number);
  const total = Date.UTC(y, (m || 1) - 1, d || 1) + now.minutes * 60000 + deltaMs;
  return nowPartsFromUTCDate(new Date(total));
}

/** ISO parts → NowParts for a 'YYYY-MM-DD' + 'HH:MM' pair. */
function meetingStart(m: Meeting): number {
  return toMin(m.startTime);
}
function meetingEnd(m: Meeting): number {
  return toMin(m.endTime);
}

/**
 * Derive the effective phase of a meeting.
 * `now` defaults to the browser clock; callers that have a server clock
 * should pass it instead (see DataProvider.serverNow).
 */
export function meetingPhase(m: Meeting, now: NowParts = browserNow()): MeetingPhase {
  if (m.status === 'cancelled') return 'cancelled';
  if (m.status === 'completed') return 'completed';
  // scheduled → time-based
  const nowMin = now.minutes;
  if (m.date > now.date) return 'upcoming';
  if (m.date < now.date) return 'missed'; // a past scheduled meeting without a recorded completion
  // same day
  if (nowMin < meetingStart(m)) return 'upcoming';
  if (nowMin > meetingEnd(m)) return 'missed';
  return 'ongoing';
}

/**
 * Is the meeting eligible to be joined right now?
 * Only while the meeting is within its scheduled window (or up to
 * JOIN_WINDOW_MINUTES before the start). Upcoming meetings outside the
 * window, missed and cancelled meetings NEVER show a Join button.
 */
export function canJoinNow(m: Meeting, now: NowParts = browserNow()): boolean {
  const phase = meetingPhase(m, now);
  if (phase === 'ongoing') return true;
  if (phase === 'upcoming' && m.date === now.date && now.minutes >= meetingStart(m) - JOIN_WINDOW_MINUTES) {
    return true;
  }
  return false;
}

/** Phase → badge styling + label (single source of truth for every view). */
export const PHASE_BADGES: Record<MeetingPhase, { cls: string; label: string }> = {
  upcoming: { cls: 'blue', label: 'Scheduled' },
  ongoing: { cls: 'green', label: 'Ongoing' },
  completed: { cls: 'green', label: 'Completed' },
  missed: { cls: 'red', label: 'Missed' },
  cancelled: { cls: 'slate', label: 'Cancelled' },
};

/** The scheduled (stored) status a phase filter maps to — keeps filters DB-safe. */
export function matchesPhaseFilter(m: Meeting, filter: MeetingPhase | 'all', now: NowParts): boolean {
  if (filter === 'all') return true;
  return meetingPhase(m, now) === filter;
}

/** Meetings that count as "upcoming" for lists/KPIs (excludes missed/cancelled/completed). */
export function getUpcomingByPhase<T extends { date: string; startTime: string; endTime: string; status: string }>(
  meetings: T[],
  now: NowParts,
): T[] {
  return meetings
    .filter((m) => {
      if (m.status === 'cancelled' || m.status === 'completed') return false;
      const nowMin = now.minutes;
      if (m.date > now.date) return true;
      if (m.date < now.date) return false;
      return nowMin <= toMin(m.endTime) || nowMin < toMin(m.startTime);
    })
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
}
