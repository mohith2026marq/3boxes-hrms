/* =========================================================================
 * 3Boxes HRMS — Meetings Module · date/time helpers & conflict logic
 * ======================================================================= */
import type { Meeting, RoomBooking, MeetingStatus, AttachmentKind } from './types';

/* ------------------------------ date helpers ---------------------------- */

export function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function todayYMD(): string {
  return ymd(new Date());
}

export function addDaysISO(iso: string, days: number): string {
  const d = parseISO(iso);
  d.setDate(d.getDate() + days);
  return ymd(d);
}

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function fmtDate(iso: string): string {
  return parseISO(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); // Dec 12, 2026
}

export function fmtDateShort(iso: string): string {
  return parseISO(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); // Dec 12
}

export function weekday(iso: string): string {
  return parseISO(iso).toLocaleDateString('en-US', { weekday: 'short' }); // Thu
}

export function monthLabel(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); // December 2026
}

export function isSameISO(a: string, b: string): boolean {
  return a === b;
}

/* ------------------------------ time helpers ---------------------------- */

/** 'HH:MM' -> minutes since midnight */
export function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
}

/** minutes since midnight -> 'HH:MM' */
export function fromMin(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 'HH:MM' -> '10:00 AM' */
export function fmtTime(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function fmtRange(a: string, b: string): string {
  return `${fmtTime(a)} – ${fmtTime(b)}`;
}

export function durationLabel(a: string, b: string): string {
  const mins = toMin(b) - toMin(a);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} hr ${m} min` : h === 1 ? '1 Hour' : `${h} Hours`;
}

export function minutesBetween(a: string, b: string): number {
  return toMin(b) - toMin(a);
}

/** datetime of a meeting for sorting */
export function meetingDT(m: Meeting): number {
  return parseISO(m.date).getTime() + toMin(m.startTime) * 60000;
}

export function endDT(m: Meeting): number {
  return parseISO(m.date).getTime() + toMin(m.endTime) * 60000;
}

export function nowMin(): number {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
}

export function nowStamp(): string {
  return new Date().toISOString();
}

/* ------------------------- conflict / availability ----------------------- */

export interface Occupies {
  date: string;
  startTime: string;
  endTime: string;
}

export function overlaps(a: Occupies, b: Occupies): boolean {
  return a.date === b.date && toMin(a.startTime) < toMin(b.endTime) && toMin(b.startTime) < toMin(a.endTime);
}

/** All room occupancy sources: explicit bookings + non-cancelled meetings that use the room. */
export function roomOccupancy(roomId: string, meetings: Meeting[], bookings: RoomBooking[]): Occupies[] {
  const out: Occupies[] = [];
  for (const m of meetings) {
    if (m.roomId === roomId && m.status !== 'cancelled') out.push({ date: m.date, startTime: m.startTime, endTime: m.endTime });
  }
  for (const b of bookings) out.push({ date: b.date, startTime: b.startTime, endTime: b.endTime });
  return out;
}

/** Check whether a slot is free for the given room. Returns the conflicting source label or null. */
export function roomConflict(
  roomId: string,
  slot: Occupies,
  meetings: Meeting[],
  bookings: RoomBooking[],
  opts: { ignoreMeetingId?: string; ignoreBookingId?: string } = {}
): { label: string } | null {
  for (const m of meetings) {
    if (m.roomId !== roomId || m.status === 'cancelled') continue;
    if (opts.ignoreMeetingId && m.id === opts.ignoreMeetingId) continue;
    if (overlaps(slot, m)) return { label: m.title };
  }
  for (const b of bookings) {
    if (b.roomId !== roomId) continue;
    if (opts.ignoreBookingId && b.id === opts.ignoreBookingId) continue;
    if (overlaps(slot, b)) return { label: b.purpose };
  }
  return null;
}

/* ------------------------------ misc utils ------------------------------ */

export function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

export function meetingLocation(m: Meeting, roomName?: string | null): string {
  if (m.type === 'online') return 'Online';
  if (m.type === 'hybrid') return roomName ? `${roomName} + Online` : 'Hybrid';
  return roomName || 'In-Person';
}

export function statusCounts<T extends { status: string }>(items: T): Record<string, number> {
  return items as never;
}

export function sortMeetings(list: Meeting[], dir: 1 | -1 = 1): Meeting[] {
  return [...list].sort((a, b) => (meetingDT(a) - meetingDT(b)) * dir);
}

export function isOverdue(dueDate: string, status: string): boolean {
  return status !== 'completed' && dueDate < todayYMD();
}

export function dueSoonest(a: { dueDate: string }, b: { dueDate: string }): number {
  return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
}

export function periodRange(filter: 'day' | 'week' | 'month' | 'year'): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  switch (filter) {
    case 'day':
      return { from: todayYMD(), to: todayYMD() };
    case 'week': {
      const dow = now.getDay(); // 0 Sun .. 6 Sat — use Mon-start week
      const shift = dow === 0 ? 6 : dow - 1;
      const start = new Date(y, m, d - shift);
      const end = new Date(y, m, d - shift + 6);
      return { from: ymd(start), to: ymd(end) };
    }
    case 'month':
      return { from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)) };
    case 'year':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
}

export function inPeriod(iso: string, from: string, to: string): boolean {
  return iso >= from && iso <= to;
}

export function downloadFile(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ------------------------- attachment file helpers ----------------------- */

/** Bytes -> human readable size ("734 KB", "1.8 MB"). */
export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Extension ('pdf', 'pptx', …) or 'other' for unknown types. */
export function extKind(name: string): AttachmentKind {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['pdf', 'pptx', 'docx', 'xlsx'].includes(ext)) return ext as AttachmentKind;
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image';
  return 'other';
}

export const ATTACHMENT_ACCEPT = '.pdf,.pptx,.ppt,.docx,.doc,.xlsx,.xls,.csv,.txt,.md,.png,.jpg,.jpeg,.gif,.webp,.zip';
