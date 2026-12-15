/* =========================================================================
 * 3Boxes HRMS — Meetings Module · central data store (prototype backend)
 * -------------------------------------------------------------------------
 * A single store instance is shared by EVERY screen. All CRUD flows through
 * it, so the dashboard, calendar, KPI cards and sub-screens always show the
 * same consistent data. Persistence: localStorage. When the real backend is
 * ready, swap this implementation behind the same method signatures.
 * ======================================================================= */
import type { Database, Meeting, MeetingInput, Room, RoomInput, RoomBooking, BookingInput, Minutes, MinutesInput, ActionItem, ActionItemInput, ID } from './types';
import { ConflictError } from './types';
import { buildSeedDatabase } from './seed';
import { overlaps, roomConflict, uid, nowStamp, toMin, periodRange, inPeriod, fmtBytes, extKind } from './utils';
import type { Attachment } from './types';

const STORAGE_KEY = '3boxes-hrms-meetings-v1';
export const STORE_KEY = STORAGE_KEY; // shared with DataProvider's local→server migration
const FILE_STORE_KEY = '3boxes-hrms-meetings-files-v1';

/* Local file storage limits (localStorage-backed prototype mode). The
 * server-backed mode raises these via the API (10 MB per file). */
export const LOCAL_FILE_MAX_BYTES = 2 * 1024 * 1024;   // 2 MB per file
export const LOCAL_STORE_MAX_BYTES = 4 * 1024 * 1024;  // 4 MB total stored

interface StoredFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  dataUrl: string; // actual file content, base64
}

function readFileAsDataUrl(file: File, onProgress?: (pct: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) onProgress(Math.round((ev.loaded / ev.total) * 70));
    };
    reader.onerror = () => reject(new Error(`Could not read “${file.name}”.`));
    reader.onload = () => {
      if (onProgress) onProgress(80);
      resolve(String(reader.result));
    };
    reader.readAsDataURL(file);
  });
}

function loadFileStore(): Record<string, StoredFile> {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(FILE_STORE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveFileStore(files: Record<string, StoredFile>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FILE_STORE_KEY, JSON.stringify(files));
  } catch {
    /* quota exceeded — surfaced through upload errors instead */
  }
}

type Listener = () => void;

class MeetingsStore {
  private db: Database | null = null;
  private listeners = new Set<Listener>();

  /* ------------------------------ lifecycle ----------------------------- */

  getDb(): Database {
    if (this.db) return this.db;
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Database;
          if (parsed && parsed.version === 1 && Array.isArray(parsed.meetings)) {
            this.db = parsed;
            return this.db;
          }
        }
      } catch {
        /* fall through to seed */
      }
      this.db = buildSeedDatabase();
      this.persist();
    } else {
      // server-side render snapshot: seed values keep markup deterministic
      this.db = buildSeedDatabase();
    }
    return this.db;
  }

  persist(): void {
    if (typeof window === 'undefined' || !this.db) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.db));
    } catch {
      /* storage full / unavailable — prototype keeps working in memory */
    }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  reset(): void {
    this.db = buildSeedDatabase();
    this.persist();
    this.emit();
  }

  /* ------------------------------ meetings ------------------------------ */

  createMeeting(input: MeetingInput): Meeting {
    const db = this.getDb();
    if (!input.title.trim()) throw new ConflictError('Meeting title is required.');
    if (toMin(input.endTime) <= toMin(input.startTime)) throw new ConflictError('End time must be later than the start time.');
    if (input.participantIds.length === 0) throw new ConflictError('At least one participant is required.');
    if (input.type !== 'online' && !input.roomId) throw new ConflictError('A meeting room is required for in-person and hybrid meetings.');
    if (input.type !== 'in-person' && !input.meetingLink) throw new ConflictError('A meeting link is required for online and hybrid meetings.');
    if (input.roomId) {
      const conflict = roomConflict(input.roomId, { date: input.date, startTime: input.startTime, endTime: input.endTime }, db.meetings, db.bookings);
      if (conflict) throw new ConflictError(`Room is not available at that time (conflicts with “${conflict.label}”).`);
    }
    const duplicates = db.meetings.find(
      (m) => m.title.trim().toLowerCase() === input.title.trim().toLowerCase() && m.date === input.date && m.startTime === input.startTime && m.status !== 'cancelled'
    );
    if (duplicates) throw new ConflictError('A meeting with the same title, date and start time already exists.');
    const meeting: Meeting = {
      id: uid('m'),
      ...input,
      status: 'scheduled',
      attendance: input.participantIds.map((id) => ({ employeeId: id, status: 'pending' as const })),
      createdAt: nowStamp(),
      updatedAt: nowStamp(),
    };
    db.meetings.push(meeting);
    // an in-person/hybrid meeting implicitly reserves the room
    this.persist();
    this.emit();
    return meeting;
  }

  updateMeeting(id: ID, input: MeetingInput): Meeting {
    const db = this.getDb();
    const idx = db.meetings.findIndex((m) => m.id === id);
    if (idx === -1) throw new ConflictError('Meeting not found.');
    if (!input.title.trim()) throw new ConflictError('Meeting title is required.');
    if (toMin(input.endTime) <= toMin(input.startTime)) throw new ConflictError('End time must be later than the start time.');
    if (input.participantIds.length === 0) throw new ConflictError('At least one participant is required.');
    if (input.type !== 'online' && !input.roomId) throw new ConflictError('A meeting room is required for in-person and hybrid meetings.');
    if (input.type !== 'in-person' && !input.meetingLink) throw new ConflictError('A meeting link is required for online and hybrid meetings.');
    if (input.roomId) {
      const conflict = roomConflict(input.roomId, { date: input.date, startTime: input.startTime, endTime: input.endTime }, db.meetings, db.bookings, { ignoreMeetingId: id });
      if (conflict) throw new ConflictError(`Room is not available at that time (conflicts with “${conflict.label}”).`);
    }
    const existing = db.meetings[idx];
    const participantsChanged = existing.participantIds.join() !== input.participantIds.join();
    const next: Meeting = {
      ...existing,
      ...input,
      status: existing.status,
      attendance: participantsChanged
        ? input.participantIds.map((pid) => ({ employeeId: pid, status: existing.attendance.find((a) => a.employeeId === pid)?.status ?? 'pending' as const }))
        : existing.attendance,
      updatedAt: nowStamp(),
    };
    db.meetings[idx] = next;
    this.persist();
    this.emit();
    return next;
  }

  setMeetingStatus(id: ID, status: Meeting['status']): void {
    const db = this.getDb();
    const m = db.meetings.find((x) => x.id === id);
    if (!m) return;
    m.status = status;
    if (status === 'completed') {
      m.attendance = m.attendance.map((a) => (a.status === 'pending' ? { ...a, status: 'attended' as const } : a));
    }
    m.updatedAt = nowStamp();
    this.persist();
    this.emit();
  }

  setAttendance(meetingId: ID, employeeId: ID, mark: 'attended' | 'missed'): void {
    const db = this.getDb();
    const m = db.meetings.find((x) => x.id === meetingId);
    if (!m) return;
    const rec = m.attendance.find((a) => a.employeeId === employeeId);
    if (rec) rec.status = mark;
    m.updatedAt = nowStamp();
    this.persist();
    this.emit();
  }

  deleteMeeting(id: ID): void {
    const db = this.getDb();
    db.meetings = db.meetings.filter((m) => m.id !== id);
    db.minutesList = db.minutesList.filter((min) => min.meetingId !== id);
    db.actionItems = db.actionItems.map((a) => (a.meetingId === id ? { ...a, meetingId: null, updatedAt: nowStamp() } : a));
    this.persist();
    this.emit();
  }

  /* ------------------------------ bookings ------------------------------ */

  createBooking(input: BookingInput): RoomBooking {
    const db = this.getDb();
    if (!input.purpose.trim()) throw new ConflictError('Booking purpose is required.');
    if (toMin(input.endTime) <= toMin(input.startTime)) throw new ConflictError('End time must be later than the start time.');
    const conflict = roomConflict(input.roomId, { date: input.date, startTime: input.startTime, endTime: input.endTime }, db.meetings, db.bookings);
    if (conflict) throw new ConflictError(`Room is already booked at that time (conflicts with “${conflict.label}”).`);
    const booking: RoomBooking = {
      id: uid('bk'),
      ...input,
      meetingId: null,
      createdAt: nowStamp(),
    };
    db.bookings.push(booking);
    this.persist();
    this.emit();
    return booking;
  }

  updateBooking(id: ID, input: BookingInput): RoomBooking {
    const db = this.getDb();
    const idx = db.bookings.findIndex((b) => b.id === id);
    if (idx === -1) throw new ConflictError('Booking not found.');
    if (!input.purpose.trim()) throw new ConflictError('Booking purpose is required.');
    if (toMin(input.endTime) <= toMin(input.startTime)) throw new ConflictError('End time must be later than the start time.');
    const conflict = roomConflict(input.roomId, { date: input.date, startTime: input.startTime, endTime: input.endTime }, db.meetings, db.bookings, { ignoreBookingId: id });
    if (conflict) throw new ConflictError(`Room is already booked at that time (conflicts with “${conflict.label}”).`);
    const next: RoomBooking = { ...db.bookings[idx], ...input, meetingId: db.bookings[idx].meetingId };
    db.bookings[idx] = next;
    this.persist();
    this.emit();
    return next;
  }

  cancelBooking(id: ID): void {
    const db = this.getDb();
    db.bookings = db.bookings.filter((b) => b.id !== id);
    this.persist();
    this.emit();
  }

  /* --------------------------- room management --------------------------- */
  /* Prototype-mode mirror of the server rules: unique names, image '' →
   * default, upcoming activity blocks delete, history retires the room. */

  createRoom(input: RoomInput): Room {
    const db = this.getDb();
    const name = input.name.trim();
    if (!name) throw new ConflictError('Room name is required.');
    if (!Number.isFinite(input.capacity) || input.capacity < 1) throw new ConflictError('Room capacity must be at least 1.');
    if ([...(db.rooms || []), ...(db.allRooms || [])].some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      throw new ConflictError('A meeting room with this name already exists.');
    }
    const room: Room = {
      id: uid('room'),
      name,
      capacity: Math.round(input.capacity),
      facilities: input.facilities,
      image: input.image || '/rooms/default-room.png',
      description: input.description,
      location: input.location,
      isActive: input.isActive === false ? false : true,
    };
    db.rooms.push(room);
    db.allRooms = [...(db.allRooms || db.rooms), room];
    this.persist();
    this.emit();
    return room;
  }

  updateRoom(id: ID, input: Partial<RoomInput>): Room {
    const db = this.getDb();
    const idx = db.rooms.findIndex((r) => r.id === id);
    const allIdx = (db.allRooms || []).findIndex((r) => r.id === id);
    if (idx === -1 && allIdx === -1) throw new ConflictError('Meeting room not found.');
    const current = idx !== -1 ? db.rooms[idx] : (db.allRooms || [])[allIdx];
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw new ConflictError('Room name is required.');
      const dupe = [...db.rooms, ...(db.allRooms || [])].some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase());
      if (dupe) throw new ConflictError('A meeting room with this name already exists.');
    }
    const next: Room = {
      ...current,
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.capacity != null ? { capacity: Math.round(input.capacity) } : {}),
      ...(input.facilities !== undefined ? { facilities: input.facilities } : {}),
      ...(input.image !== undefined ? { image: input.image || '/rooms/default-room.png' } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive === true } : {}),
    };
    if (idx !== -1) db.rooms[idx] = next;
    if (allIdx !== -1) {
      const all = db.allRooms || [];
      all[allIdx] = next;
      db.allRooms = all;
    } else if (db.allRooms) {
      db.allRooms = [...db.allRooms, next];
    }
    this.persist();
    this.emit();
    return next;
  }

  deleteRoom(id: ID): 'deleted' | 'retired' {
    const db = this.getDb();
    const room = db.rooms.find((r) => r.id === id) || (db.allRooms || []).find((r) => r.id === id);
    if (!room) throw new ConflictError('Meeting room not found.');
    const today = new Date().toISOString().slice(0, 10);
    const upcoming =
      db.bookings.filter((b) => b.roomId === id && b.date >= today).length +
      db.meetings.filter((m) => m.roomId === id && m.status !== 'cancelled' && m.date >= today).length;
    if (upcoming > 0) {
      throw new ConflictError(`This room cannot be removed — it has ${upcoming} upcoming reservation${upcoming === 1 ? '' : 's'} or meeting${upcoming === 1 ? '' : 's'}. Cancel or reschedule them first.`);
    }
    const history =
      db.bookings.filter((b) => b.roomId === id).length +
      db.meetings.filter((m) => m.roomId === id).length;
    if (history > 0) {
      // Retire: leaves the bookable set but stays in allRooms for history.
      db.rooms = db.rooms.filter((r) => r.id !== id);
      room.isActive = false;
      db.allRooms = [...(db.allRooms || []), room].filter((r, i, arr) => arr.findIndex((x) => x.id === r.id) === i);
      this.persist();
      this.emit();
      return 'retired';
    }
    db.rooms = db.rooms.filter((r) => r.id !== id);
    db.allRooms = (db.allRooms || []).filter((r) => r.id !== id);
    this.persist();
    this.emit();
    return 'deleted';
  }

  /* ------------------------------- minutes ------------------------------ */

  createMinutes(input: MinutesInput): Minutes {
    const db = this.getDb();
    if (db.minutesList.find((m) => m.meetingId === input.meetingId)) throw new ConflictError('Minutes already exist for this meeting.');
    if (!input.summary.trim()) throw new ConflictError('Summary is required.');
    const minutes: Minutes = {
      id: uid('min'),
      ...input,
      createdAt: nowStamp(),
      updatedAt: nowStamp(),
    };
    db.minutesList.push(minutes);
    this.persist();
    this.emit();
    return minutes;
  }

  updateMinutes(id: ID, input: MinutesInput): Minutes {
    const db = this.getDb();
    const idx = db.minutesList.findIndex((m) => m.id === id);
    if (idx === -1) throw new ConflictError('Minutes not found.');
    if (!input.summary.trim()) throw new ConflictError('Summary is required.');
    db.minutesList[idx] = { ...db.minutesList[idx], ...input, updatedAt: nowStamp() };
    this.persist();
    this.emit();
    return db.minutesList[idx];
  }

  deleteMinutes(id: ID): void {
    const db = this.getDb();
    db.minutesList = db.minutesList.filter((m) => m.id !== id);
    this.persist();
    this.emit();
  }

  /* ----------------------------- action items ---------------------------- */

  createActionItem(input: ActionItemInput): ActionItem {
    const db = this.getDb();
    if (!input.title.trim()) throw new ConflictError('Action item title is required.');
    const dupe = db.actionItems.find((a) => a.title.trim().toLowerCase() === input.title.trim().toLowerCase() && a.dueDate === input.dueDate && a.assignedToId === input.assignedToId);
    if (dupe) throw new ConflictError('This action item already exists for the same person and due date.');
    const item: ActionItem = {
      id: uid('ai'),
      ...input,
      createdAt: nowStamp(),
      updatedAt: nowStamp(),
    };
    db.actionItems.push(item);
    this.persist();
    this.emit();
    return item;
  }

  updateActionItem(id: ID, input: ActionItemInput): ActionItem {
    const db = this.getDb();
    const idx = db.actionItems.findIndex((a) => a.id === id);
    if (idx === -1) throw new ConflictError('Action item not found.');
    if (!input.title.trim()) throw new ConflictError('Action item title is required.');
    db.actionItems[idx] = { ...db.actionItems[idx], ...input, updatedAt: nowStamp() };
    this.persist();
    this.emit();
    return db.actionItems[idx];
  }

  setActionStatus(id: ID, status: ActionItem['status']): void {
    const db = this.getDb();
    const a = db.actionItems.find((x) => x.id === id);
    if (!a) return;
    a.status = status;
    a.updatedAt = nowStamp();
    this.persist();
    this.emit();
  }

  deleteActionItem(id: ID): void {
    const db = this.getDb();
    db.actionItems = db.actionItems.filter((a) => a.id !== id);
    this.persist();
    this.emit();
  }

  /* ---------------------------- attachments ----------------------------- */

  /** Store a real uploaded file (prototype mode: file content is persisted in
   *  localStorage as a data URL; the returned Attachment references it by id). */
  async uploadAttachment(
    file: File,
    _ctx: { meetingId?: ID; minutesId?: ID } = {},
    onProgress?: (pct: number) => void
  ): Promise<Attachment> {
    if (file.size === 0) throw new ConflictError(`“${file.name}” is empty.`);
    if (file.size > LOCAL_FILE_MAX_BYTES) {
      throw new ConflictError(`“${file.name}” is ${fmtBytes(file.size)} — the local prototype storage limit is 2 MB per file. Sign in to upload files up to 10 MB.`);
    }
    const files = loadFileStore();
    const used = Object.values(files).reduce((n, f) => n + f.size, 0);
    if (used + file.size > LOCAL_STORE_MAX_BYTES) {
      throw new ConflictError('Local attachment storage is full (4 MB). Remove older attachments, or sign in so files are stored on the server.');
    }
    const dataUrl = await readFileAsDataUrl(file, onProgress);
    const id = uid('file');
    files[id] = { id, name: file.name, mime: file.type || 'application/octet-stream', size: file.size, dataUrl };
    saveFileStore(files);
    if (onProgress) onProgress(100);
    return {
      id,
      name: file.name,
      size: fmtBytes(file.size),
      sizeBytes: file.size,
      kind: extKind(file.name),
      mime: file.type || 'application/octet-stream',
      url: `local:${id}`,
      stored: true,
    };
  }

  /** Remove stored file content for an attachment (metadata removal is the
   *  caller's job — the owning meeting/minutes record). */
  deleteAttachmentFile(id: ID): void {
    if (typeof window === 'undefined' || !id) return;
    const files = loadFileStore();
    if (files[id]) {
      delete files[id];
      saveFileStore(files);
    }
  }

  /** Fetch the actual stored bytes for download. */
  async getAttachmentBlob(att: Attachment): Promise<Blob> {
    if (att.url?.startsWith('local:') && typeof window !== 'undefined') {
      const files = loadFileStore();
      const rec = files[att.url.slice(6)];
      if (!rec) throw new ConflictError(`The stored file for “${att.name}” is no longer available in this browser.`);
      const res = await fetch(rec.dataUrl);
      return res.blob();
    }
    if (att.url && !att.url.startsWith('local:')) {
      const res = await fetch(att.url, { credentials: 'include' });
      if (!res.ok) throw new ConflictError(`Could not download “${att.name}” (${res.status}).`);
      return res.blob();
    }
    throw new ConflictError(`“${att.name}” is a prototype placeholder — no file was uploaded for it.`);
  }
}

/* Singleton — one store shared across the whole application. */
export const store = new MeetingsStore();

/* ------------------------------ selectors -------------------------------- */

export function getUpcomingMeetings(db: Database): Meeting[] {
  const now = Date.now();
  return db.meetings
    .filter((m) => m.status === 'scheduled')
    .filter((m) => {
      const end = new Date(`${m.date}T${m.endTime}`).getTime();
      const start = new Date(`${m.date}T${m.startTime}`).getTime();
      return end >= now || start >= now;
    })
    .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
}

export function getKpis(db: Database) {
  const upcoming = getUpcomingMeetings(db).length;
  const completed = db.meetings.filter((m) => m.status === 'completed').length;
  const rooms = db.rooms.length;
  const pendingActions = db.actionItems.filter((a) => a.status === 'pending').length;
  return { upcoming, completed, rooms, pendingActions };
}

export function getInsights(db: Database, filter: 'day' | 'week' | 'month' | 'year', userId: ID) {
  const { from, to } = periodRange(filter);
  const relevant = db.meetings.filter((m) => inPeriod(m.date, from, to));
  let attended = 0;
  let missed = 0;
  let pending = 0;
  for (const m of relevant) {
    const mine = m.organizerId === userId || m.participantIds.includes(userId);
    if (!mine) continue;
    if (m.status === 'scheduled' || m.status === 'cancelled') {
      pending += m.status === 'scheduled' ? 1 : 0;
      continue;
    }
    const rec = m.attendance.find((a) => a.employeeId === userId);
    if (rec?.status === 'attended') attended++;
    else if (rec?.status === 'missed') missed++;
    else if (m.organizerId === userId) attended++; // organizer without a record -> present
    else missed++;
  }
  const total = attended + missed + pending;
  const rate = attended + missed > 0 ? Math.round((attended / (attended + missed)) * 100) : 0;
  return { attended, missed, pending, total, rate, from, to };
}
