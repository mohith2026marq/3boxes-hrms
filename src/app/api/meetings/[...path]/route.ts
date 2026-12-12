import { NextRequest, NextResponse } from 'next/server';
import { getDb, getPlatformDb, getTenantSlugFromRequest } from '@/lib/tenant-db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

/**
 * Meetings Module API — single consolidated route (all endpoints behind one
 * serverless function, following the hr-letters catch-all convention for the
 * Vercel Hobby plan 12-function limit).
 *
 * Endpoints (all require a valid session token; data goes to the existing
 * HRMS tenant database through the canonical `getDb` router):
 *
 *   GET    /api/meetings/state                     — full module snapshot
 *   POST   /api/meetings/meetings                  — create meeting
 *   PATCH  /api/meetings/meetings/{id}             — update / reschedule
 *   DELETE /api/meetings/meetings/{id}             — delete (+ cascades)
 *   POST   /api/meetings/meetings/{id}/status      — set status (scheduled/completed/cancelled)
 *   POST   /api/meetings/meetings/{id}/attendance  — mark attendance
 *   POST   /api/meetings/bookings                  — create room booking (overlap-safe)
 *   PATCH  /api/meetings/bookings/{id}             — update booking (overlap-safe)
 *   DELETE /api/meetings/bookings/{id}             — cancel booking
 *   POST   /api/meetings/minutes                   — create minutes (one per meeting)
 *   PATCH  /api/meetings/minutes/{id}              — update minutes
 *   DELETE /api/meetings/minutes/{id}              — delete minutes
 *   POST   /api/meetings/action-items              — create action item
 *   PATCH  /api/meetings/action-items/{id}         — update action item
 *   POST   /api/meetings/action-items/{id}/status  — set status
 *   DELETE /api/meetings/action-items/{id}         — delete action item
 *   POST   /api/meetings/attachments               — upload a real file (multipart)
 *   GET    /api/meetings/attachments/{id}          — download the stored file
 *   DELETE /api/meetings/attachments/{id}          — delete stored file
 *   POST   /api/meetings/rooms                     — create room (admins)
 *   PATCH  /api/meetings/rooms/{id}                — update room (admins)
 *   DELETE /api/meetings/rooms/{id}                — deactivate room (admins)
 */

type Ctx = { params: Promise<{ path?: string[] }> };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const ADMIN_ROLES = ['super_admin', 'tenant_admin', 'admin', 'hr_admin', 'company_hr_admin'];

/* ------------------------------ helpers --------------------------------- */

function json(data: unknown, status = 200) {
  return NextResponse.json(data as Record<string, unknown>, { status, headers: CORS });
}

function bad(message: string, status = 400) {
  return json({ error: message }, status);
}

/** 'YYYY-MM-DD' -> Date at UTC midnight. */
function toDBDate(dateStr: string): Date {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

/** Date -> 'YYYY-MM-DD'. */
function fromDBDate(dt: Date): string {
  return new Date(dt).toISOString().slice(0, 10);
}

function toMin(t: string): number {
  const [h, m] = String(t).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function parseJsonArray(raw: unknown): unknown[] {
  if (raw == null) return [];
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?';

const hueOf = (id: string): number => {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
};

const nowIso = () => new Date().toISOString();

/**
 * The company clock: current date + minutes in the TENANT'S timezone.
 * Returned by GET /state as `serverNow` so every client derives meeting
 * phases from the same company timezone (not the visitor's browser clock).
 */
async function serverNowParts(request: Request): Promise<{ date: string; minutes: number; tz: string }> {
  let tz = 'UTC';
  try {
    const platformDb = getPlatformDb();
    const slug = await getTenantSlugFromRequest(request as NextRequest);
    const tenant = slug
      ? await platformDb.tenant.findUnique({ where: { slug }, select: { timezone: true } }).catch(() => null)
      : null;
    if (tenant?.timezone) tz = tenant.timezone;
  } catch {
    /* default UTC */
  }
  // Format the current UTC instant in the tenant timezone via Intl offsets.
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
    const parts = {} as Record<string, string>;
    for (const p of fmt.formatToParts(new Date())) parts[p.type] = p.value;
    const hh = parseInt(parts.hour || '0', 10) % 24;
    const mm = parseInt(parts.minute || '0', 10);
    return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: hh * 60 + mm, tz };
  } catch {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, minutes: d.getHours() * 60 + d.getMinutes(), tz: 'UTC' };
  }
}

/** Field pickers shared by every row mapper. */
function mapRoom(r: Record<string, unknown>) {
  return {
    id: r.id as string,
    name: r.name as string,
    capacity: Number(r.capacity ?? 8),
    facilities: parseJsonArray(r.facilities).map(String),
    image: (r.image as string) || '/file.svg',
    description: (r.description as string) || '',
    location: (r.location as string) || null,
  };
}

function mapMeeting(m: Record<string, unknown>) {
  return {
    id: m.id as string,
    title: m.title as string,
    description: (m.description as string) || '',
    agenda: (m.agenda as string) || '',
    notes: (m.notes as string) || '',
    date: fromDBDate(m.date as Date),
    startTime: m.startTime as string,
    endTime: m.endTime as string,
    type: m.type as string,
    organizerId: (m.organizerId as string) || '',
    participantIds: parseJsonArray(m.participants).map(String),
    department: (m.department as string) || '',
    roomId: (m.roomId as string) || null,
    meetingLink: (m.meetingLink as string) || null,
    attachments: parseJsonArray(m.attachments),
    status: m.status as string,
    attendance: parseJsonArray(m.attendance),
    createdAt: m.createdAt ? new Date(m.createdAt as Date).toISOString() : nowIso(),
    updatedAt: m.updatedAt ? new Date(m.updatedAt as Date).toISOString() : nowIso(),
  };
}

function mapBooking(b: Record<string, unknown>) {
  return {
    id: b.id as string,
    roomId: b.roomId as string,
    date: fromDBDate(b.date as Date),
    startTime: b.startTime as string,
    endTime: b.endTime as string,
    purpose: b.purpose as string,
    bookedById: (b.bookedById as string) || '',
    sendInvite: Boolean(b.sendInvite),
    meetingId: (b.meetingId as string) || null,
    createdAt: b.createdAt ? new Date(b.createdAt as Date).toISOString() : nowIso(),
  };
}

function mapMinutes(m: Record<string, unknown>) {
  return {
    id: m.id as string,
    meetingId: m.meetingId as string,
    summary: m.summary as string,
    keyPoints: parseJsonArray(m.keyPoints).map(String),
    decisions: parseJsonArray(m.decisions).map(String),
    attachments: parseJsonArray(m.attachments),
    createdAt: m.createdAt ? new Date(m.createdAt as Date).toISOString() : nowIso(),
    updatedAt: m.updatedAt ? new Date(m.updatedAt as Date).toISOString() : nowIso(),
  };
}

function mapActionItem(a: Record<string, unknown>) {
  return {
    id: a.id as string,
    title: a.title as string,
    meetingId: (a.meetingId as string) || null,
    assignedToId: (a.assignedToId as string) || '',
    department: (a.department as string) || '',
    dueDate: fromDBDate(a.dueDate as Date),
    priority: a.priority as string,
    status: a.status as string,
    description: (a.description as string) || '',
    createdAt: a.createdAt ? new Date(a.createdAt as Date).toISOString() : nowIso(),
    updatedAt: a.updatedAt ? new Date(a.updatedAt as Date).toISOString() : nowIso(),
  };
}

/** Validate a meeting payload; returns an error string or null. */
function validateMeetingInput(input: Record<string, unknown>): string | null {
  if (!String(input.title ?? '').trim()) return 'Meeting title is required.';
  if (!input.date) return 'Date is required.';
  if (toMin(String(input.endTime)) <= toMin(String(input.startTime))) return 'End time must be later than the start time.';
  const participants = Array.isArray(input.participantIds) ? input.participantIds : [];
  if (participants.length === 0) return 'At least one participant is required.';
  const type = String(input.type);
  if (type !== 'online' && !input.roomId) return 'A meeting room is required for in-person and hybrid meetings.';
  if (type !== 'in-person' && !String(input.meetingLink ?? '').trim()) return 'A meeting link is required for online and hybrid meetings.';
  return null;
}

/** Validate a booking payload. */
function validateBookingInput(input: Record<string, unknown>): string | null {
  if (!String(input.purpose ?? '').trim()) return 'Booking purpose is required.';
  if (toMin(String(input.endTime)) <= toMin(String(input.startTime))) return 'End time must be later than the start time.';
  if (!input.roomId) return 'A room is required.';
  if (!input.date) return 'Date is required.';
  return null;
}

/* ------------------------- overlap prevention --------------------------- */

type Tx = {
  $queryRawUnsafe: (q: string, ...p: unknown[]) => Promise<Record<string, unknown>[]>;
  $executeRawUnsafe: (q: string, ...p: unknown[]) => Promise<number>;
};

/**
 * Room-overlap check inside a transaction that first takes a per-room
 * advisory lock — concurrent booking attempts for the same room are
 * serialized, so two simultaneous requests can never both pass the check.
 * Both occupancy sources are considered: explicit bookings and
 * non-cancelled meetings that use the room.
 */
async function overlapConflicts(
  tx: Tx,
  roomId: string,
  dateStr: string,
  startTime: string,
  endTime: string,
  opts: { ignoreMeetingId?: string; ignoreBookingId?: string } = {}
): Promise<string | null> {
  const lockKey = Math.abs([...roomId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7));
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock($1)', lockKey);
  const start = toMin(startTime);
  const end = toMin(endTime);
  const date = dateStr.slice(0, 10);

  const meetings = await tx.$queryRawUnsafe(
    'SELECT "id", "title", "startTime", "endTime" FROM "Meeting" WHERE "roomId" = $1 AND "status" <> \'cancelled\' AND TO_CHAR("date", \'YYYY-MM-DD\') = $2 ORDER BY "createdAt" DESC LIMIT 100',
    roomId,
    date
  );
  for (const m of meetings) {
    if (opts.ignoreMeetingId && m.id === opts.ignoreMeetingId) continue;
    if (start < toMin(String(m.endTime)) && toMin(String(m.startTime)) < end) return String(m.title);
  }

  const bookings = await tx.$queryRawUnsafe(
    'SELECT "id", "purpose", "startTime", "endTime" FROM "RoomBooking" WHERE "roomId" = $1 AND TO_CHAR("date", \'YYYY-MM-DD\') = $2 ORDER BY "createdAt" DESC LIMIT 200',
    roomId,
    date
  );
  for (const b of bookings) {
    if (opts.ignoreBookingId && b.id === opts.ignoreBookingId) continue;
    if (start < toMin(String(b.endTime)) && toMin(String(b.startTime)) < end) return String(b.purpose);
  }
  return null;
}

/* ------------------------------ the route -------------------------------- */

async function dispatch(request: Request, method: string, path: string[]): Promise<Response> {
  const db = await getDb(request as NextRequest);

  /* ---- auth ---- */
  const token = getTokenFromHeaders(request);
  const decoded = token ? await verifyToken(token) : null;
  if (!decoded) return json({ error: 'Unauthorized' }, 401);
  const userId = String((decoded as Record<string, unknown>).userId || '');
  const role = String((decoded as Record<string, unknown>).role || 'employee');
  const email = String((decoded as Record<string, unknown>).email || '');

  /* ---- resolve the caller's employee record + company scope ---- */
  let me: Record<string, unknown> | null = null;
  try {
    me = (await db.employee.findFirst({
      where: { userId },
      select: { id: true, companyId: true, firstName: true, lastName: true },
    })) as Record<string, unknown> | null;
    if (!me && email) {
      me = (await db.employee.findFirst({
        where: { email },
        select: { id: true, companyId: true, firstName: true, lastName: true },
      })) as Record<string, unknown> | null;
    }
  } catch {
    me = null;
  }
  const myEmployeeId = me ? String(me.id) : '';
  const myCompanyId = me ? ((me.companyId as string) || null) : null;

  const url = new URL(request.url);
  const queryCompanyId = url.searchParams.get('companyId');

  /* Lazy body parsing — only JSON requests read their body here; multipart
   * uploads (attachments) keep the stream for formData() in their handler. */
  let cachedJson: Record<string, unknown> | null | undefined; // undefined = not read yet
  const getJsonInput = async (): Promise<Record<string, unknown>> => {
    if (cachedJson !== undefined) return (cachedJson ?? {}) as Record<string, unknown>;
    const contentType = request.headers.get('content-type') || '';
    try {
      cachedJson = contentType.includes('application/json') ? ((await request.json()) as Record<string, unknown>) : null;
    } catch {
      cachedJson = null;
    }
    return (cachedJson ?? {}) as Record<string, unknown>;
  };
  const input = method === 'GET' || method === 'DELETE' ? {} : await getJsonInput();
  const companyId = (input.companyId as string) || queryCompanyId || myCompanyId || null;

  const [root, ...rest] = path;
  const id = rest[0];

  /* ════════════════════════ GET state (full snapshot) ═══════════════════ */

  if (method === 'GET' && root === 'state') {
    try {
      let rooms = (await db.meetingRoom.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } })) as unknown as Record<string, unknown>[];
      // First run on a fresh database: register the standard meeting rooms
      // (same set as the prototype). Additive only — never deletes anything.
      if (rooms.length === 0) {
        const std: [string, number, string[], string, string, string][] = [
          ['Conference Room A', 12, ['Projector', 'Wi-Fi', 'Video Conferencing'], '/rooms/room-a.jpg', 'Spacious room for team meetings and presentations.', 'Floor 2'],
          ['Meeting Room B', 8, ['Whiteboard', 'Wi-Fi'], '/rooms/room-b.jpg', 'Ideal for small team discussions.', 'Floor 2'],
          ['Conference Room C', 20, ['Projector', 'Video Conferencing', 'Air Conditioning'], '/rooms/room-c.jpg', 'Perfect for large meetings and workshops.', 'Floor 3'],
          ['Meeting Room D', 6, ['TV Display', 'Air Conditioning'], '/rooms/room-d.jpg', 'Compact room for quick meetings.', 'Floor 1'],
        ];
        for (const [name, capacity, facilities, image, description, location] of std) {
          await db.meetingRoom.create({ data: { name, capacity, facilities: JSON.stringify(facilities), image, description, location } });
        }
        rooms = (await db.meetingRoom.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } })) as unknown as Record<string, unknown>[];
      }

      const meetings = (await db.meeting.findMany({
        where: companyId ? { companyId } : {},
        orderBy: [{ date: 'desc' }, { startTime: 'asc' }],
      })) as unknown as Record<string, unknown>[];
      const bookings = (await db.roomBooking.findMany({
        where: companyId ? { companyId } : {},
        orderBy: [{ date: 'desc' }, { startTime: 'asc' }],
      })) as unknown as Record<string, unknown>[];
      const minutesList = (await db.meetingMinutes.findMany({
        where: companyId ? { companyId } : {},
        orderBy: { createdAt: 'desc' },
      })) as unknown as Record<string, unknown>[];
      const actionItems = (await db.meetingActionItem.findMany({
        where: companyId ? { companyId } : {},
        orderBy: [{ dueDate: 'asc' }],
      })) as unknown as Record<string, unknown>[];

      const employeesRaw = (await db.employee.findMany({
        where: { status: 'active', ...(companyId ? { companyId } : {}) },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          avatar: true,
          companyId: true,
          designation: { select: { title: true } },
          department: { select: { name: true } },
        },
        take: 500,
      })) as unknown as Record<string, unknown>[];

      const employees = employeesRaw.map((e) => {
        const name = `${(e.firstName ?? '') as string} ${(e.lastName ?? '') as string}`.trim() || 'Team Member';
        return {
          id: String(e.id),
          name,
          role: ((e.designation as Record<string, unknown> | null)?.title as string) || 'Employee',
          department: ((e.department as Record<string, unknown> | null)?.name as string) || 'General',
          initials: initialsOf(name),
          hue: hueOf(String(e.id)),
        };
      });

      return json({
        version: 1,
        mode: 'server',
        currentUserId: myEmployeeId,
        // Company clock in the tenant timezone — the anchor every client
        // uses to derive upcoming / ongoing / missed phases consistently.
        serverNow: await serverNowParts(request),
        rooms: rooms.map(mapRoom),
        meetings: meetings.map(mapMeeting),
        bookings: bookings.map(mapBooking),
        minutesList: minutesList.map(mapMinutes),
        actionItems: actionItems.map(mapActionItem),
        employees,
      });
    } catch (e) {
      console.error('[meetings] GET state error:', e);
      return bad('Could not load meetings data.', 500);
    }
  }

  /* ════════════════════════ MEETINGS ═══════════════════════════════════ */

  if (root === 'meetings') {
    /* ---- create ---- */
    if (method === 'POST' && !id) {
      const err = validateMeetingInput(input);
      if (err) return bad(err);
      const dateStr = String(input.date).slice(0, 10);
      try {
        const dupe = await db.meeting.findFirst({
          where: { title: String(input.title).trim(), date: toDBDate(dateStr), startTime: String(input.startTime) },
        });
        if (dupe && dupe.status !== 'cancelled') return bad('A meeting with the same title, date and start time already exists.', 409);

        let conflictLabel: string | null = null;
        if (input.roomId) {
          conflictLabel = await db.$transaction(async (tx) =>
            overlapConflicts(tx as unknown as Tx, String(input.roomId), dateStr, String(input.startTime), String(input.endTime))
          );
        }
        if (conflictLabel) return bad(`Room is not available at that time (conflicts with “${conflictLabel}”).`, 409);

        const created = await db.meeting.create({
          data: {
            title: String(input.title).trim(),
            description: String(input.description ?? ''),
            agenda: String(input.agenda ?? input.description ?? ''),
            notes: String(input.notes ?? ''),
            date: toDBDate(dateStr),
            startTime: String(input.startTime),
            endTime: String(input.endTime),
            type: String(input.type ?? 'online'),
            status: 'scheduled',
            organizerId: String(input.organizerId ?? myEmployeeId) || null,
            participants: JSON.stringify(Array.isArray(input.participantIds) ? input.participantIds : []),
            attendance: JSON.stringify(
              (Array.isArray(input.participantIds) ? input.participantIds : []).map((pid: string) => ({ employeeId: pid, status: 'pending' }))
            ),
            department: String(input.department ?? ''),
            roomId: (input.roomId as string) || null,
            meetingLink: (input.meetingLink as string) || null,
            attachments: JSON.stringify(Array.isArray(input.attachments) ? input.attachments : []),
            companyId,
          },
        });
        return json({ meeting: mapMeeting(created as unknown as Record<string, unknown>) }, 201);
      } catch (e) {
        console.error('[meetings] create meeting error:', e);
        return bad('Could not create the meeting.', 500);
      }
    }

    /* ---- update ---- */
    if (method === 'PATCH' && id) {
      const err = validateMeetingInput(input);
      if (err) return bad(err);
      const dateStr = String(input.date).slice(0, 10);
      try {
        const existing = await db.meeting.findUnique({ where: { id } });
        if (!existing) return bad('Meeting not found.', 404);

        const dupe = await db.meeting.findFirst({
          where: { title: String(input.title).trim(), date: toDBDate(dateStr), startTime: String(input.startTime) },
        });
        if (dupe && dupe.id !== id && dupe.status !== 'cancelled') return bad('A meeting with the same title, date and start time already exists.', 409);

        if (input.roomId) {
          const conflictLabel = await db.$transaction(async (tx) =>
            overlapConflicts(tx as unknown as Tx, String(input.roomId), dateStr, String(input.startTime), String(input.endTime), { ignoreMeetingId: id })
          );
          if (conflictLabel) return bad(`Room is not available at that time (conflicts with “${conflictLabel}”).`, 409);
        }

        const participants = Array.isArray(input.participantIds) ? input.participantIds : [];
        const prevAttendance = parseJsonArray(existing.attendance);
        const attendance = participants.map((pid: string) => {
          const prev = prevAttendance.find((a) => (a as Record<string, unknown>).employeeId === pid) as Record<string, unknown> | undefined;
          return { employeeId: pid, status: (prev?.status as string) ?? 'pending' };
        });

        const updated = await db.meeting.update({
          where: { id },
          data: {
            title: String(input.title).trim(),
            description: String(input.description ?? ''),
            agenda: String(input.agenda ?? ''),
            notes: String(input.notes ?? ''),
            date: toDBDate(dateStr),
            startTime: String(input.startTime),
            endTime: String(input.endTime),
            type: String(input.type ?? 'online'),
            organizerId: String(input.organizerId ?? existing.organizerId ?? '') || null,
            participants: JSON.stringify(participants),
            attendance: JSON.stringify(attendance),
            department: String(input.department ?? ''),
            roomId: (input.roomId as string) || null,
            meetingLink: (input.meetingLink as string) || null,
            attachments: JSON.stringify(Array.isArray(input.attachments) ? input.attachments : []),
          },
        });
        return json({ meeting: mapMeeting(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] update meeting error:', e);
        return bad('Could not update the meeting.', 500);
      }
    }

    /* ---- delete ---- */
    if (method === 'DELETE' && id) {
      try {
        const existing = await db.meeting.findUnique({ where: { id } });
        if (!existing) return bad('Meeting not found.', 404);
        await db.$transaction(async (tx) => {
          await tx.meetingMinutes.deleteMany({ where: { meetingId: id } });
          await tx.meetingActionItem.updateMany({ where: { meetingId: id }, data: { meetingId: null } });
          await tx.roomBooking.updateMany({ where: { meetingId: id }, data: { meetingId: null } });
          await tx.meeting.delete({ where: { id } });
        });
        return json({ ok: true });
      } catch (e) {
        console.error('[meetings] delete meeting error:', e);
        return bad('Could not delete the meeting.', 500);
      }
    }

    /* ---- set status ---- */
    if (method === 'POST' && id && rest[1] === 'status') {
      const status = String(input.status ?? '');
      if (!['scheduled', 'completed', 'cancelled'].includes(status)) return bad('Invalid status.');
      try {
        const existing = await db.meeting.findUnique({ where: { id } });
        if (!existing) return bad('Meeting not found.', 404);
        const attendance =
          status === 'completed'
            ? parseJsonArray(existing.attendance).map((a) => {
                const rec = a as Record<string, unknown>;
                return rec.status === 'pending' ? { ...rec, status: 'attended' } : rec;
              })
            : undefined;
        const updated = await db.meeting.update({
          where: { id },
          data: { status, ...(attendance ? { attendance: JSON.stringify(attendance) } : {}) },
        });
        return json({ meeting: mapMeeting(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] set status error:', e);
        return bad('Could not update the status.', 500);
      }
    }

    /* ---- set attendance ---- */
    if (method === 'POST' && id && rest[1] === 'attendance') {
      const employeeId = String(input.employeeId ?? '');
      const mark = String(input.mark ?? '');
      if (!employeeId) return bad('employeeId is required.');
      if (!['attended', 'missed', 'pending'].includes(mark)) return bad('Invalid attendance mark.');
      try {
        const existing = await db.meeting.findUnique({ where: { id } });
        if (!existing) return bad('Meeting not found.', 404);
        const list = parseJsonArray(existing.attendance);
        const idx = list.findIndex((a) => (a as Record<string, unknown>).employeeId === employeeId);
        if (idx >= 0) {
          (list[idx] as Record<string, unknown>).status = mark;
        } else {
          list.push({ employeeId, status: mark });
        }
        const updated = await db.meeting.update({ where: { id }, data: { attendance: JSON.stringify(list) } });
        return json({ meeting: mapMeeting(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] attendance error:', e);
        return bad('Could not set attendance.', 500);
      }
    }
  }

  /* ════════════════════════ BOOKINGS ═══════════════════════════════════ */

  if (root === 'bookings') {
    if (method === 'POST' && !id) {
      const err = validateBookingInput(input);
      if (err) return bad(err);
      const dateStr = String(input.date).slice(0, 10);
      try {
        const conflictLabel = await db.$transaction(async (tx) =>
          overlapConflicts(tx as unknown as Tx, String(input.roomId), dateStr, String(input.startTime), String(input.endTime))
        );
        if (conflictLabel) return bad(`Room is already booked at that time (conflicts with “${conflictLabel}”).`, 409);
        const created = await db.roomBooking.create({
          data: {
            roomId: String(input.roomId),
            date: toDBDate(dateStr),
            startTime: String(input.startTime),
            endTime: String(input.endTime),
            purpose: String(input.purpose).trim(),
            bookedById: String(input.bookedById ?? myEmployeeId) || null,
            sendInvite: Boolean(input.sendInvite ?? true),
            meetingId: (input.meetingId as string) || null,
            companyId,
          },
        });
        return json({ booking: mapBooking(created as unknown as Record<string, unknown>) }, 201);
      } catch (e) {
        console.error('[meetings] create booking error:', e);
        return bad('Could not create the booking.', 500);
      }
    }

    if (method === 'PATCH' && id) {
      const err = validateBookingInput(input);
      if (err) return bad(err);
      const dateStr = String(input.date).slice(0, 10);
      try {
        const existing = await db.roomBooking.findUnique({ where: { id } });
        if (!existing) return bad('Booking not found.', 404);
        const conflictLabel = await db.$transaction(async (tx) =>
          overlapConflicts(tx as unknown as Tx, String(input.roomId), dateStr, String(input.startTime), String(input.endTime), { ignoreBookingId: id })
        );
        if (conflictLabel) return bad(`Room is already booked at that time (conflicts with “${conflictLabel}”).`, 409);
        const updated = await db.roomBooking.update({
          where: { id },
          data: {
            roomId: String(input.roomId),
            date: toDBDate(dateStr),
            startTime: String(input.startTime),
            endTime: String(input.endTime),
            purpose: String(input.purpose).trim(),
            sendInvite: Boolean(input.sendInvite ?? true),
            bookedById: String(input.bookedById ?? existing.bookedById ?? '') || null,
            meetingId: (input.meetingId as string) ?? ((existing.meetingId as string) || null),
          },
        });
        return json({ booking: mapBooking(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] update booking error:', e);
        return bad('Could not update the booking.', 500);
      }
    }

    if (method === 'DELETE' && id) {
      try {
        await db.roomBooking.delete({ where: { id } });
        return json({ ok: true });
      } catch (e) {
        console.error('[meetings] cancel booking error:', e);
        return bad('Could not cancel the booking.', 500);
      }
    }
  }

  /* ════════════════════════ MINUTES ════════════════════════════════════ */

  if (root === 'minutes') {
    const mapInput = (i: Record<string, unknown>) => ({
      meetingId: String(i.meetingId ?? ''),
      summary: String(i.summary ?? '').trim(),
      keyPoints: JSON.stringify(Array.isArray(i.keyPoints) ? i.keyPoints : []),
      decisions: JSON.stringify(Array.isArray(i.decisions) ? i.decisions : []),
      attachments: JSON.stringify(Array.isArray(i.attachments) ? i.attachments : []),
    });

    if (method === 'POST' && !id) {
      const data = mapInput(input);
      if (!data.meetingId) return bad('meetingId is required.');
      if (!data.summary) return bad('Summary is required.');
      try {
        const existing = await db.meetingMinutes.findUnique({ where: { meetingId: data.meetingId } });
        if (existing) return bad('Minutes already exist for this meeting.', 409);
        const created = await db.meetingMinutes.create({ data: { ...data, companyId } });
        return json({ minutes: mapMinutes(created as unknown as Record<string, unknown>) }, 201);
      } catch (e) {
        console.error('[meetings] create minutes error:', e);
        return bad('Could not save the minutes.', 500);
      }
    }

    if (method === 'PATCH' && id) {
      const data = mapInput(input);
      if (!data.summary) return bad('Summary is required.');
      try {
        const existing = await db.meetingMinutes.findUnique({ where: { id } });
        if (!existing) return bad('Minutes not found.', 404);
        const updated = await db.meetingMinutes.update({
          where: { id },
          data: { summary: data.summary, keyPoints: data.keyPoints, decisions: data.decisions, attachments: data.attachments },
        });
        return json({ minutes: mapMinutes(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] update minutes error:', e);
        return bad('Could not update the minutes.', 500);
      }
    }

    if (method === 'DELETE' && id) {
      try {
        await db.meetingMinutes.delete({ where: { id } });
        return json({ ok: true });
      } catch (e) {
        console.error('[meetings] delete minutes error:', e);
        return bad('Could not delete the minutes.', 500);
      }
    }
  }

  /* ════════════════════════ ACTION ITEMS ════════════════════════════════ */

  if (root === 'action-items') {
    const mapInput = (i: Record<string, unknown>) => ({
      title: String(i.title ?? '').trim(),
      meetingId: (i.meetingId as string) || null,
      assignedToId: String(i.assignedToId ?? '') || null,
      department: String(i.department ?? ''),
      dueDate: toDBDate(String(i.dueDate ?? '1970-01-01')),
      priority: String(i.priority ?? 'medium'),
      status: String(i.status ?? 'pending'),
      description: String(i.description ?? ''),
    });

    if (method === 'POST' && !id) {
      const data = mapInput(input);
      if (!data.title) return bad('Action item title is required.');
      if (!String(input.dueDate ?? '')) return bad('Due date is required.');
      try {
        const dupe = await db.meetingActionItem.findFirst({
          where: { title: data.title, assignedToId: data.assignedToId, dueDate: data.dueDate },
        });
        if (dupe) return bad('This action item already exists for the same person and due date.', 409);
        const created = await db.meetingActionItem.create({ data: { ...data, companyId } });
        return json({ actionItem: mapActionItem(created as unknown as Record<string, unknown>) }, 201);
      } catch (e) {
        console.error('[meetings] create action item error:', e);
        return bad('Could not create the action item.', 500);
      }
    }

    if (method === 'PATCH' && id) {
      const data = mapInput(input);
      if (!data.title) return bad('Action item title is required.');
      try {
        const existing = await db.meetingActionItem.findUnique({ where: { id } });
        if (!existing) return bad('Action item not found.', 404);
        const updated = await db.meetingActionItem.update({ where: { id }, data });
        return json({ actionItem: mapActionItem(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] update action item error:', e);
        return bad('Could not update the action item.', 500);
      }
    }

    if (method === 'POST' && id && rest[1] === 'status') {
      const status = String(input.status ?? '');
      if (!['pending', 'in-progress', 'completed'].includes(status)) return bad('Invalid status.');
      try {
        const updated = await db.meetingActionItem.update({ where: { id }, data: { status } });
        if (!updated) return bad('Action item not found.', 404);
        return json({ actionItem: mapActionItem(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] action status error:', e);
        return bad('Could not update the status.', 500);
      }
    }

    if (method === 'DELETE' && id) {
      try {
        await db.meetingActionItem.delete({ where: { id } });
        return json({ ok: true });
      } catch (e) {
        console.error('[meetings] delete action item error:', e);
        return bad('Could not delete the action item.', 500);
      }
    }
  }

  /* ════════════════════════ ATTACHMENTS (real files) ═══════════════════ */

  if (root === 'attachments') {
    /* ---- upload (multipart form: file, meetingId?, minutesId?) ---- */
    if (method === 'POST' && !id) {
      try {
        const form = await (request as NextRequest).formData();
        const file = form.get('file');
        if (!(file instanceof File)) return bad('A file is required.');
        if (file.size === 0) return bad(`“${file.name}” is empty.`);
        if (file.size > 10 * 1024 * 1024) return bad(`“${file.name}” is larger than the 10 MB limit.`);
        const meetingId = (form.get('meetingId') as string) || null;
        const minutesId = (form.get('minutesId') as string) || null;
        const buffer = Buffer.from(await file.arrayBuffer());
        const dataUrl = `data:${file.type || 'application/octet-stream'};base64,${buffer.toString('base64')}`;
        if (dataUrl.length > 14 * 1024 * 1024) return bad('File too large — max 10MB.', 413);
        const created = await db.meetingAttachment.create({
          data: {
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            fileSize: file.size,
            dataUrl,
            uploadedById: myEmployeeId || null,
            meetingId,
            minutesId,
            companyId,
          },
        });
        const sizeLabel = file.size < 1024 ? `${file.size} B` : file.size < 1024 * 1024 ? `${(file.size / 1024).toFixed(1)} KB` : `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        const kind = ['pdf', 'pptx', 'docx', 'xlsx'].includes(ext) ? ext : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext) ? 'image' : 'other';
        return json(
          {
            attachment: {
              id: created.id,
              name: created.fileName,
              size: sizeLabel,
              sizeBytes: file.size,
              kind,
              mime: created.mimeType,
              url: `/api/meetings/attachments/${created.id}`,
              stored: true,
            },
          },
          201
        );
      } catch (e) {
        console.error('[meetings] upload attachment error:', e);
        return bad('Upload failed.', 500);
      }
    }

    /* ---- download ---- */
    if (method === 'GET' && id) {
      try {
        const rec = await db.meetingAttachment.findUnique({ where: { id } });
        if (!rec) return bad('Attachment not found.', 404);
        const [, b64] = rec.dataUrl.split(',');
        const buf = Buffer.from(b64, 'base64');
        return new Response(new Uint8Array(buf), {
          headers: {
            'Content-Type': rec.mimeType || 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${rec.fileName.replace(/[^\w.\-]+/g, '_')}"`,
            'Cache-Control': 'private, max-age=0',
            ...CORS,
          },
        });
      } catch (e) {
        console.error('[meetings] download attachment error:', e);
        return bad('Could not load the attachment.', 500);
      }
    }

    /* ---- delete ---- */
    if (method === 'DELETE' && id) {
      try {
        await db.meetingAttachment.delete({ where: { id } });
        return json({ ok: true });
      } catch (e) {
        console.error('[meetings] delete attachment error:', e);
        return bad('Could not delete the attachment.', 500);
      }
    }
  }

  /* ════════════════════════ ROOMS (admin management) ═══════════════════ */

  if (root === 'rooms') {
    const isAdmin = ADMIN_ROLES.includes(role);
    if (method === 'POST' && !id) {
      if (!isAdmin) return bad('Only administrators can add meeting rooms.', 403);
      const name = String(input.name ?? '').trim();
      if (!name) return bad('Room name is required.');
      try {
        const created = await db.meetingRoom.create({
          data: {
            name,
            capacity: Number(input.capacity ?? 8),
            facilities: JSON.stringify(Array.isArray(input.facilities) ? input.facilities : []),
            image: (input.image as string) || '/file.svg',
            description: String(input.description ?? ''),
            location: (input.location as string) || null,
            companyId,
          },
        });
        return json({ room: mapRoom(created as unknown as Record<string, unknown>) }, 201);
      } catch (e) {
        console.error('[meetings] create room error:', e);
        return bad('Could not create the room.', 500);
      }
    }
    if (method === 'PATCH' && id) {
      if (!isAdmin) return bad('Only administrators can edit meeting rooms.', 403);
      try {
        const updated = await db.meetingRoom.update({
          where: { id },
          data: {
            ...(input.name ? { name: String(input.name).trim() } : {}),
            ...(input.capacity != null ? { capacity: Number(input.capacity) } : {}),
            ...(input.facilities ? { facilities: JSON.stringify(input.facilities) } : {}),
            ...(input.image ? { image: String(input.image) } : {}),
            ...(input.description != null ? { description: String(input.description) } : {}),
          },
        });
        return json({ room: mapRoom(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] update room error:', e);
        return bad('Could not update the room.', 500);
      }
    }
    if (method === 'DELETE' && id) {
      if (!isAdmin) return bad('Only administrators can remove meeting rooms.', 403);
      try {
        await db.meetingRoom.update({ where: { id }, data: { isActive: false } });
        return json({ ok: true });
      } catch (e) {
        console.error('[meetings] delete room error:', e);
        return bad('Could not remove the room.', 500);
      }
    }
  }

  /* ---- auth scope data (who am I — used by the client to label the mode) ---- */
  if (method === 'GET' && root === 'me') {
    return json({ employeeId: myEmployeeId, role, companyId });
  }

  void userId;
  return bad(`Unknown meetings endpoint: ${method} /api/meetings/${path.join('/')}`, 404);
}

/* --------------------------- exported handlers ---------------------------- */

export async function OPTIONS() {
  return NextResponse.json({}, { headers: CORS });
}
export async function GET(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return dispatch(request, 'GET', path || []);
}
export async function POST(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return dispatch(request, 'POST', path || []);
}
export async function PATCH(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return dispatch(request, 'PATCH', path || []);
}
export async function PUT(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return dispatch(request, 'PUT', path || []);
}
export async function DELETE(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return dispatch(request, 'DELETE', path || []);
}
