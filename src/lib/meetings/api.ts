import { NextRequest, NextResponse } from 'next/server';
import { getDb, getPlatformDb, getDbForTenantById, getTenantSlugFromRequest, getClientSchema } from '@/lib/tenant-db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { sendMeetingInvitationEmails, meetingChanged, originFromRequest } from '@/lib/meetings/invite-mail';


/* ──────────────────────────────────────────────────────────────────────────
 * Employee-Side Meeting Minutes · schema drift self-heal
 * -------------------------------------------------------------------------
 * The Employee-Side Meeting Minutes columns (employeeId / employeeName /
 * actionItems + the dropped one-per-meeting unique) are applied at BUILD time
 * by scripts/schema-sync.js + tenant-schema-sync.js. On tenant databases that
 * the build-time sync could not reach (per-tenant Supabase schemas behind
 * pooler URLs), the first minutes query fails with Prisma's "column does not
 * exist". These idempotent DDL statements heal the drift ON THE SAME database
 * client the failing query used, then the query is retried once — the
 * withSchemaSync belt-and-suspenders pattern used across the HRMS APIs.
 *
 * IMPORTANT — schema qualification: Prisma's query compiler qualifies every
 * regular query with the tenant schema itself, but raw $executeRawUnsafe
 * statements follow the connection's default search_path (public), which on
 * schema-per-tenant Supabase databases is the WRONG schema. The heal
 * therefore resolves the client's schema (getClientSchema) and qualifies
 * every statement with it; when the client targets the default public
 * schema (platform DB / database-per-tenant setups) the statements stay
 * unqualified. Both variants are attempted when a schema is known, so the
 * heal also covers pooler connections whose search_path is already correct.
 * ────────────────────────────────────────────────────────────────────────── */
const MINUTES_HEAL_COLUMNS: [string, string][] = [
  ['employeeId', 'TEXT'],
  ['employeeName', 'TEXT'],
  ['actionItems', 'TEXT'],
];

function minutesHealStatements(schema: string | null): string[] {
  const t = (table: string) => (schema ? `"${schema}"."${table}"` : `"${table}"`);
  const idx = (name: string) => (schema ? `"${schema}"."${name}"` : `"${name}"`);
  const stmts: string[] = [];
  for (const [col, type] of MINUTES_HEAL_COLUMNS) {
    stmts.push(`ALTER TABLE ${t('MeetingMinutes')} ADD COLUMN IF NOT EXISTS "${col}" ${type}`);
  }
  stmts.push(`CREATE INDEX IF NOT EXISTS "MeetingMinutes_employeeId_idx" ON ${t('MeetingMinutes')}("employeeId")`);
  stmts.push(`CREATE INDEX IF NOT EXISTS "MeetingMinutes_meetingId_idx" ON ${t('MeetingMinutes')}("meetingId")`);
  stmts.push(`DROP INDEX IF EXISTS ${idx('MeetingMinutes_meetingId_key')}`);
  if (schema) {
    /* Cover the case where the pooler connection's search_path already
     * points at the tenant schema (unqualified forms then hit the right
     * tables) — idempotent, so running both sets is always safe. */
    for (const stmt of minutesHealStatements(null)) stmts.push(stmt);
  }
  return stmts;
}

/** Wrap a MeetingMinutes query with drift self-heal (see above).
 * Same semantics as withSchemaSync (drift error → idempotent heal → retry
 * once) but implemented inline so heal failures are aggregated into the
 * thrown error — diagnosable through the authenticated 500 diag field.
 *
 * Ownership fallback (live-drift fix): on Supabase schema-per-tenant setups
 * every tenant schema lives in the SAME single database as the platform
 * (public) schema, but the tenant connection logs in as the tenant ROLE —
 * which is NOT the owner of the tables (they were restored/migrated by the
 * postgres user). The tenant-role connection can read and write rows, but
 * every ALTER TABLE heal statement fails with 42501 "must be owner of table
 * MeetingMinutes", so the drift never heals and the module 500s forever.
 * The PLATFORM client (src/lib/db, DATABASE_URL) connects as the table-
 * owning postgres user in the very same database — so the schema-QUALIFIED
 * DDL is re-attempted through it whenever the tenant-role heal could not fix
 * the drift. Idempotent statements, additive-only: no risk either way. */
async function minutesWithHeal<T>(db: unknown, fn: () => Promise<T>): Promise<T> {
  const client = db as { $executeRawUnsafe: (query: string) => Promise<unknown> };
  const schema = getClientSchema(db as object);
  const statements = minutesHealStatements(schema);
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/column .* does not exist|does not exist in the current database|relation .* does not exist/i.test(msg)) {
      throw err;
    }
    const tenantHealErrors: string[] = [];
    for (const stmt of statements) {
      try {
        await client.$executeRawUnsafe(stmt);
      } catch (healErr) {
        tenantHealErrors.push(String(healErr instanceof Error ? healErr.message : healErr).slice(0, 80));
      }
    }
    /* Ownership fallback — see comment above. Only the schema-QUALIFIED
     * statements are safe here: the platform client's search_path resolves
     * to the public schema, so unqualified forms would alter the WRONG
     * (platform public) table. When the request itself targets the public
     * schema there is nothing to fall back to (the same client owns it). */
    const platformHealErrors: string[] = [];
    if (schema) {
      const platform = getPlatformDb() as unknown as { $executeRawUnsafe: (query: string) => Promise<unknown> };
      const qualified = statements.filter((s) => s.includes(`"${schema}".`));
      for (const stmt of qualified) {
        try {
          await platform.$executeRawUnsafe(stmt);
        } catch (healErr) {
          platformHealErrors.push(String(healErr instanceof Error ? healErr.message : healErr).slice(0, 80));
        }
      }
    }
    try {
      return await fn(); // retry once after the heal
    } catch (retryErr) {
      const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
      throw new Error(
        `minutes heal failed (schema=${schema ?? 'public'}; tenantErrs=[${tenantHealErrors.slice(0, 2).join(' | ')}]; platformErrs=[${platformHealErrors.slice(0, 2).join(' | ')}]); retry: ${retryMsg.slice(0, 90)}`
      );
    }
  }
}

/* ──────────────────────────────────────────────────────────────────────────
 * Invitation email-delivery columns · drift self-heal (same pattern as the
 * minutes heal above). The tracking columns (emailStatus / emailSentAt /
 * lastEmailAttemptAt / emailError / reminderSentAt) are applied at BUILD
 * time by scripts/schema-sync.js + scripts/tenant-schema-sync.js; on tenant
 * databases the build could not reach, the first invitation write fails
 * with "column does not exist" — this heal applies the idempotent DDL on
 * the same client and retries once.
 * ────────────────────────────────────────────────────────────────────────── */
const INVITATION_HEAL_COLUMNS: [string, string][] = [
  ['emailStatus', `TEXT DEFAULT 'pending'`],
  ['emailSentAt', 'TIMESTAMP(3)'],
  ['lastEmailAttemptAt', 'TIMESTAMP(3)'],
  ['emailError', 'TEXT'],
  ['reminderSentAt', 'TIMESTAMP(3)'],
];

function invitationHealStatements(schema: string | null): string[] {
  const t = (table: string) => (schema ? `"${schema}"."${table}"` : `"${table}"`);
  const stmts: string[] = [];
  for (const [col, type] of INVITATION_HEAL_COLUMNS) {
    stmts.push(`ALTER TABLE ${t('MeetingInvitation')} ADD COLUMN IF NOT EXISTS "${col}" ${type}`);
  }
  if (schema) {
    for (const stmt of invitationHealStatements(null)) stmts.push(stmt);
  }
  return stmts;
}

async function invitationsWithHeal<T>(db: unknown, fn: () => Promise<T>): Promise<T> {
  const client = db as { $executeRawUnsafe: (query: string) => Promise<unknown> };
  const schema = getClientSchema(db as object);
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/column .* does not exist|does not exist in the current database/i.test(msg)) {
      throw err;
    }
    for (const stmt of invitationHealStatements(schema)) {
      try {
        await client.$executeRawUnsafe(stmt);
      } catch {
        /* ownership fallback below, same as the minutes heal */
      }
    }
    if (schema) {
      const platform = getPlatformDb() as unknown as { $executeRawUnsafe: (query: string) => Promise<unknown> };
      const qualified = invitationHealStatements(schema).filter((s) => s.includes(`"${schema}".`));
      for (const stmt of qualified) {
        try {
          await platform.$executeRawUnsafe(stmt);
        } catch {
          /* best-effort */
        }
      }
    }
    return await fn(); // retry once after the heal
  }
}

/* Typed control-flow markers so a wrapped minutes query can surface its own
 * HTTP status (404/409) instead of the generic 500 the heal wrapper would
 * otherwise re-throw. */
class NotFound404 extends Error {}
class Conflict409 extends Error {}

/* TEMPORARY DIAGNOSTIC (to be removed): surfaces the underlying DB error
 * class in authenticated 500 responses so live drift issues are diagnosable. */
function diagOf(e: unknown): string | undefined {
  const msg = e instanceof Error ? e.message : String(e);
  return process.env.NODE_ENV === 'production' ? msg.slice(0, 460) : undefined;
}


/**
 * Meetings Module API — shared dispatch implementation.
 *
 * Invoked from BOTH the /api/meetings/[...path] catch-all route and the
 * literal route files (state, meetings, meetings/[id]/status, bookings,
 * minutes, action-items, rooms, attachments, me). The literal files exist
 * because some Vercel build configurations do not route catch-all segments
 * reliably (production-domain /_not-found bug that left the module running
 * in local prototype mode); literal routes match on every build system.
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
 *   POST   /api/meetings/minutes                   — create the official minutes (one admin record per meeting; employee submissions never block it)
 *   PATCH  /api/meetings/minutes/{id}              — update minutes
 *   DELETE /api/meetings/minutes/{id}              — delete minutes
 *   POST   /api/meetings/action-items              — create action item
 *   PATCH  /api/meetings/action-items/{id}         — update action item
 *   POST   /api/meetings/action-items/{id}/status  — set status
 *   DELETE /api/meetings/action-items/{id}         — delete action item
 *   POST   /api/meetings/attachments               — upload a real file (multipart; employees: only to their own minutes)
 *   GET    /api/meetings/attachments/{id}          — download the stored file
 *   DELETE /api/meetings/attachments/{id}          — delete stored file (employees: only their own minutes files)
 *   POST   /api/meetings/rooms                     — create room (admins)
 *   PATCH  /api/meetings/rooms/{id}                — update room (admins)
 *   DELETE /api/meetings/rooms/{id}                — delete room (admins; upcoming bookings block, past history retires)
 *
 *   POST   /api/meetings/my/minutes                — employee: submit OWN minutes for a meeting they attend
 *   PATCH  /api/meetings/my/minutes/{id}           — employee: edit OWN submission only (server-enforced)
 *   DELETE /api/meetings/my/minutes/{id}           — employee: delete OWN submission only (server-enforced)
 *                                                   (multiple employees can submit independently for the
 *                                                    same meeting; all submissions are shared with the
 *                                                    Admin Meeting Minutes page through this table)
 *
 *   POST   /api/meetings/invitations/resend        — admin: retry FAILED invitation emails / remind
 *                                                   non-responders (cooldown-guarded)
 */

type Ctx = { params: Promise<{ path?: string[] }> };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const ADMIN_ROLES = ['super_admin', 'tenant_admin', 'admin', 'hr_admin', 'company_hr_admin'];

/* Roles allowed to WRITE meetings-module records (create/update/delete
 * meetings, rooms, minutes, bookings, attachments, other people's action
 * items). Employee self-service roles are read-only by design: their only
 * writes are their OWN invitation responses and their OWN action-item
 * status/progress notes, enforced per-record under the /my subtree below. */
const WRITE_ROLES = [...ADMIN_ROLES, 'manager'];

/* Valid RSVP answers for a meeting invitation. */
const INVITATION_STATUSES = ['invited', 'accepted', 'declined', 'tentative'];

/** Map a MeetingInvitation row to the API shape (Employee-Side Meetings).
 * The email-delivery fields are optional on older databases (pre-sync rows
 * read back with their schema defaults), so they map defensively. */
function mapInvitation(r: Record<string, unknown>) {
  return {
    id: r.id as string,
    meetingId: r.meetingId as string,
    employeeId: r.employeeId as string,
    status: r.status as string,
    respondedAt: r.respondedAt ? new Date(r.respondedAt as Date).toISOString() : null,
    createdAt: r.createdAt ? new Date(r.createdAt as Date).toISOString() : nowIso(),
    updatedAt: r.updatedAt ? new Date(r.updatedAt as Date).toISOString() : nowIso(),
    emailStatus: (r.emailStatus as string) || 'pending', // pending | sent | failed
    emailSentAt: r.emailSentAt ? new Date(r.emailSentAt as Date).toISOString() : null,
    lastEmailAttemptAt: r.lastEmailAttemptAt ? new Date(r.lastEmailAttemptAt as Date).toISOString() : null,
    emailError: (r.emailError as string) || null,
    reminderSentAt: r.reminderSentAt ? new Date(r.reminderSentAt as Date).toISOString() : null,
  };
}

/** Sum two email-delivery summaries (the update path can send both an
 * invite for new participants and an update email for the rest). */
function mergeSummaries(
  a: Awaited<ReturnType<typeof sendMeetingInvitationEmails>>,
  b: Awaited<ReturnType<typeof sendMeetingInvitationEmails>>,
): Awaited<ReturnType<typeof sendMeetingInvitationEmails>> {
  return {
    attempted: a.attempted + b.attempted,
    sent: a.sent + b.sent,
    failed: a.failed + b.failed,
    pending: a.pending + b.pending,
    skipped: a.skipped + b.skipped,
  };
}

/* Professional default image served from public/rooms/ — used whenever a
 * room has no uploaded photo so a card never renders blank. */
const DEFAULT_ROOM_IMAGE = '/rooms/default-room.png';

/* Room image uploads are stored as base64 data URLs in the existing
 * MeetingRoom.image column (the same storage scheme HRMS profile photos
 * use). Accept JPG/JPEG/PNG/WEBP up to ~2 MB encoded payload. */
const ROOM_IMAGE_DATAURL_RE = /^data:image\/(?:png|jpe?g|webp);base64,/i;
const ROOM_IMAGE_MAX_CHARS = 2 * 1024 * 1024;

function normalizeRoomImage(raw: unknown): { image: string | null; error: string | null } {
  const s = raw == null ? '' : String(raw).trim();
  if (!s) return { image: DEFAULT_ROOM_IMAGE, error: null }; // none → default
  if (ROOM_IMAGE_DATAURL_RE.test(s)) {
    if (s.length > ROOM_IMAGE_MAX_CHARS) {
      return { image: null, error: 'Room image is too large — choose an image up to 2 MB (JPG, PNG or WEBP).' };
    }
    return { image: s, error: null };
  }
  if (/^data:/i.test(s)) return { image: null, error: 'Unsupported image format — use JPG, PNG or WEBP.' };
  // Path-style reference to an existing bundled image (e.g. /rooms/room-a.jpg).
  if (/^[-\w./]+\.(png|jpe?g|webp|svg)$/i.test(s)) return { image: s, error: null };
  return { image: null, error: 'Room image must be an uploaded JPG, PNG or WEBP picture.' };
}

function sanitizeFacilities(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((f) => String(f).trim()).filter((f) => f.length > 0 && f.length < 80);
}

/* ------------------------------ helpers --------------------------------- */

function json(data: unknown, status = 200) {
  return NextResponse.json(data as Record<string, unknown>, { status, headers: CORS });
}

function bad(message: string, status = 400, diag?: string) {
  return json(diag ? { error: message, diag } : { error: message }, status);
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

/* Participant-id sanitizer (2026-12-21 live-data finding): the production
 * dummy data contains meetings whose participants JSON holds literal
 * "null"/"undefined" strings (e.g. ["null","null"]) — a script-era write
 * with String(null) ids. Those ids can never resolve to an Employee row but
 * still produce PHANTOM invitation rows and phantom participant chips.
 * Every write path normalizes ids through here, and every read path drops
 * them, so garbage can neither be stored nor surface in the UI. */
const BAD_PID = new Set(['', 'null', 'undefined', 'false', '0', '[object object]']);
function cleanParticipantIds(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of list) {
    const pid = String(v ?? '').trim();
    if (!pid || BAD_PID.has(pid.toLowerCase())) continue;
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push(pid);
  }
  return out;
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
    image: (r.image as string) || DEFAULT_ROOM_IMAGE,
    description: (r.description as string) || '',
    location: (r.location as string) || null,
    isActive: r.isActive === undefined ? true : Boolean(r.isActive),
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
    participantIds: cleanParticipantIds(parseJsonArray(m.participants)),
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
    // Employee-Side Meeting Minutes: the submitting employee. null = the
    // official/admin-authored record (created from the admin module).
    employeeId: (m.employeeId as string) || null,
    employeeName: (m.employeeName as string) || null,
    summary: m.summary as string,
    keyPoints: parseJsonArray(m.keyPoints).map(String),
    decisions: parseJsonArray(m.decisions).map(String),
    actionItems: parseJsonArray(m.actionItems).map(String),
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
    progressNotes: parseJsonArray(a.progressNotes),
    createdAt: a.createdAt ? new Date(a.createdAt as Date).toISOString() : nowIso(),
    updatedAt: a.updatedAt ? new Date(a.updatedAt as Date).toISOString() : nowIso(),
  };
}

/** Validate a meeting payload; returns an error string or null. */
function validateMeetingInput(input: Record<string, unknown>): string | null {
  if (!String(input.title ?? '').trim()) return 'Meeting title is required.';
  if (!input.date) return 'Date is required.';
  if (toMin(String(input.endTime)) <= toMin(String(input.startTime))) return 'End time must be later than the start time.';
  /* Cleaned ids count for the "at least one participant" rule — a payload of
   * ["null","null"] must be rejected, not silently accepted. */
  if (cleanParticipantIds(input.participantIds).length === 0) return 'At least one participant is required.';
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
  let db = await getDb(request as NextRequest);

  /* ---- auth ---- */
  const token = getTokenFromHeaders(request);
  const decoded = token ? await verifyToken(token) : null;
  if (!decoded) return json({ error: 'Unauthorized' }, 401);
  const userId = String((decoded as Record<string, unknown>).userId || '');
  const role = String((decoded as Record<string, unknown>).role || 'employee');
  const email = String((decoded as Record<string, unknown>).email || '');
  /* Tenant id from the trusted session — used for the invitation emails'
   * in-app notifications and tenant branding. */
  const jwtTenantId = String((decoded as Record<string, unknown>).tenantId || '');

  /* ---- resolve the caller's employee record + company scope ----
   * Two-phase lookup (the same pattern /api/auth/login and /api/auth/me
   * use): first the request-routed database, then — when the caller is not
   * an employee of THAT database (e.g. a tenant admin browsing from a host
   * that routes to the platform/test database) — the tenant database named
   * by the session token. Without the second phase currentUserId stayed
   * empty, every /meetings/schedule visit hung on "Loading…" forever and
   * all writes went to the wrong database. */
  const meSelect = {
    id: true, companyId: true, firstName: true, lastName: true, status: true,
    designation: { select: { title: true } },
    department: { select: { name: true } },
  } as const;
  let me: Record<string, unknown> | null = null;
  try {
    me = (await db.employee.findFirst({
      where: { userId },
      select: meSelect as never,
    })) as Record<string, unknown> | null;
    if (!me && email) {
      me = (await db.employee.findFirst({
        where: { email },
        select: meSelect as never,
      })) as Record<string, unknown> | null;
    }
  } catch {
    me = null;
  }
  if (!me) {
    const jwtTenantId = String((decoded as Record<string, unknown>).tenantId || '');
    if (jwtTenantId) {
      try {
        const tenantDb = await getDbForTenantById(jwtTenantId);
        if (tenantDb) {
          const meInTenant = (await tenantDb.employee.findFirst({
            where: { userId },
            select: meSelect as never,
          })) as Record<string, unknown> | null;
          if (meInTenant) {
            me = meInTenant;
            db = tenantDb; // scope the whole module to the caller's tenant DB
          }
        }
      } catch {
        /* tenant DB unreachable — keep the request-routed database */
      }
    }
  }
  /* Final fallback (Schedule Loading fix): an admin account with NO
   * employee record at all (e.g. a tenant_admin never linked to an
   * Employee row) would leave `me` null, currentUserId empty and
   * /meetings/schedule stuck on "Loading…" forever. Synthesize the caller
   * entry from the logged-in User row, keyed by the stable `user:<id>`.
   * organizer/participants/assignedTo are plain JSON string columns —
   * never foreign keys — so this id is safe to persist and round-trip. */
  if (!me && userId) {
    try {
      const userRow = (await db.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true },
      })) as Record<string, unknown> | null;
      if (userRow) {
        const userName = String(userRow.name ?? '') || email || 'You';
        const nameParts = userName.split(' ').filter(Boolean);
        me = {
          id: `user:${userId}`,
          companyId: null,
          firstName: nameParts[0] ?? '',
          lastName: nameParts.slice(1).join(' '),
          designation: null,
          department: null,
        };
      }
    } catch {
      /* User table not reachable on this database — module stays read-only */
    }
  }
  const myEmployeeId = me ? String(me.id) : '';
  const myCompanyId = me ? ((me.companyId as string) || null) : null;

  /* Server-enforced RBAC (Employee-Side Meetings): employee self-service
   * roles get a read-only view of shared records; admin/manager roles keep
   * the full module. Enforced here at the API layer, never only in the UI. */
  const canWriteMeetings = WRITE_ROLES.includes(role);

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
      const minutesList = (await minutesWithHeal(
        db,
        () => db.meetingMinutes.findMany({
          where: companyId ? { companyId } : {},
          orderBy: { createdAt: 'desc' },
        })
      )) as unknown as Record<string, unknown>[];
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
          email: true,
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
          /* Official email (Meeting Invitations) — shown on the admin's
           * attendee response tracking list. */
          email: (e.email as string) || '',
        };
      });

      /* Guarantee: the signed-in caller is ALWAYS resolvable among the
       * employees (Issue 1 — /meetings/schedule waits on this). The scoped
       * query above can exclude them (inactive status, >500 rows, a
       * company filter that differs from their own row), so re-add their
       * own record from the resolved `me` row when missing. */
      if (myEmployeeId && !employees.some((e) => e.id === myEmployeeId) && me) {
        const meName = `${(me.firstName ?? '') as string} ${(me.lastName ?? '') as string}`.trim() || email || 'You';
        employees.unshift({
          id: myEmployeeId,
          name: meName,
          role: ((me.designation as Record<string, unknown> | null)?.title as string) || 'Employee',
          department: ((me.department as Record<string, unknown> | null)?.name as string) || 'General',
          initials: initialsOf(meName),
          hue: hueOf(myEmployeeId),
          email: '',
        });
      }

      /* allRooms — the full managed set (active + retired); `rooms` stays
       * the bookable set. Room management screens need the retired rooms
       * so historical bookings keep resolving to a real room card. */
      const allRooms = (await db.meetingRoom.findMany({ orderBy: { name: 'asc' } })) as unknown as Record<string, unknown>[];

      /* Invitation responses for the snapshot's meetings (Employee-Side
       * Meetings + Meeting Invitations delivery tracking). Real rows are
       * returned as stored; participants without a row yet are synthesized
       * as 'invited' with delivery 'pending' so admin screens always see
       * the effective RSVP state without any write-on-read. */
      const stateMeetingIds = meetings.map((m) => String(m.id));
      const invitationRows = stateMeetingIds.length
        ? ((await invitationsWithHeal(db, () =>
            db.meetingInvitation.findMany({ where: { meetingId: { in: stateMeetingIds } } })
          )) as unknown as Record<string, unknown>[])
        : [];
      const invIndex = new Map(invitationRows.map((r) => [`${r.meetingId}|${r.employeeId}`, r]));
      const invitations: Record<string, unknown>[] = [];
      for (const m of meetings) {
        /* Invitations exist for the SELECTED PARTICIPANTS only — the
         * organizer schedules the meeting and does not RSVP to themself. */
        const pids = cleanParticipantIds(parseJsonArray(m.participants));
        for (const pid of pids) {
          const row = invIndex.get(`${m.id}|${pid}`);
          invitations.push(
            row
              ? mapInvitation(row)
              : {
                  id: `virtual:${m.id}:${pid}`,
                  meetingId: String(m.id),
                  employeeId: pid,
                  status: 'invited',
                  respondedAt: null,
                  createdAt: m.createdAt ? new Date(m.createdAt as Date).toISOString() : nowIso(),
                  updatedAt: m.updatedAt ? new Date(m.updatedAt as Date).toISOString() : nowIso(),
                  emailStatus: 'pending',
                  emailSentAt: null,
                  lastEmailAttemptAt: null,
                  emailError: null,
                  reminderSentAt: null,
                }
          );
        }
      }

      return json({
        version: 1,
        mode: 'server',
        currentUserId: myEmployeeId,
        // Company clock in the tenant timezone — the anchor every client
        // uses to derive upcoming / ongoing / missed phases consistently.
        serverNow: await serverNowParts(request),
        rooms: rooms.map(mapRoom),
        allRooms: allRooms.map(mapRoom),
        meetings: meetings.map(mapMeeting),
        bookings: bookings.map(mapBooking),
        minutesList: minutesList.map(mapMinutes),
        actionItems: actionItems.map(mapActionItem),
        invitations,
        employees,
      });
    } catch (e) {
      console.error('[meetings] GET state error:', e);
      return bad('Could not load meetings data.', 500, diagOf(e));
    }
  }

  /* ════════════════════════ MEETINGS ═══════════════════════════════════ */

  if (root === 'meetings') {
    /* ---- create ---- */
    if (method === 'POST' && !id) {
      if (!canWriteMeetings) return bad('Only administrators and managers can schedule meetings.', 403);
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
            participants: JSON.stringify(cleanParticipantIds(input.participantIds)),
            attendance: JSON.stringify(
              cleanParticipantIds(input.participantIds).map((pid: string) => ({ employeeId: pid, status: 'pending' }))
            ),
            department: String(input.department ?? ''),
            roomId: (input.roomId as string) || null,
            meetingLink: (input.meetingLink as string) || null,
            attachments: JSON.stringify(Array.isArray(input.attachments) ? input.attachments : []),
            companyId,
          },
        });
        /* Auto-generate the invitation rows for every selected participant
         * (shown to them on the Employee-Side Meetings dashboard). */
        let createdPids: string[] = [];
        try {
          createdPids = cleanParticipantIds(parseJsonArray(created.participants));
          if (createdPids.length > 0) {
            await invitationsWithHeal(db, () =>
              db.meetingInvitation.createMany({
                data: createdPids.map((employeeId) => ({ meetingId: created.id, employeeId, status: 'invited' })),
                skipDuplicates: true,
              })
            );
          }
        } catch { /* best-effort — never block the create */ }

        /* ─── Automatic invitation emails (Meeting Invitations feature) ───
         * The meeting is SAVED at this point — email delivery is strictly
         * after-the-fact and best-effort: a failed send is recorded on the
         * invitation row (emailStatus 'failed'/'pending' + reason) and can
         * be retried by the admin; it can never roll the meeting back.
         * Duplicate sends are impossible: 'invite' mode only touches rows
         * whose emailStatus is still 'pending'. */
        let emailDelivery: Record<string, number> | undefined;
        if (createdPids.length > 0) {
          try {
            const nowParts = await serverNowParts(request);
            const summary = await sendMeetingInvitationEmails({
              db,
              meetingId: created.id,
              mode: 'invite',
              employeeIds: createdPids,
              tenantId: jwtTenantId || undefined,
              origin: originFromRequest(request),
              tz: nowParts.tz,
            });
            emailDelivery = { ...summary };
          } catch (e) {
            console.error('[meetings] invitation emails failed (meeting stays scheduled):', e instanceof Error ? e.message : e);
          }
        }

        return json({ meeting: mapMeeting(created as unknown as Record<string, unknown>), ...(emailDelivery ? { emailDelivery } : {}) }, 201);
      } catch (e) {
        console.error('[meetings] create meeting error:', e);
        return bad('Could not create the meeting.', 500);
      }
    }

    /* ---- update ---- */
    if (method === 'PATCH' && id) {
      if (!canWriteMeetings) return bad('Only administrators and managers can edit meetings.', 403);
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

        const participants = cleanParticipantIds(input.participantIds);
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
        /* Participants added by this edit receive their invitation rows
         * (idempotent — existing responses are never overwritten). */
        let updatedPids: string[] = [];
        let newPids: string[] = [];
        try {
          updatedPids = Array.from(new Set(parseJsonArray(updated.participants).map(String)));
          const prevPids = new Set(cleanParticipantIds(parseJsonArray(existing.participants)));
          newPids = updatedPids.filter((p) => !prevPids.has(p));
          if (updatedPids.length > 0) {
            await invitationsWithHeal(db, () =>
              db.meetingInvitation.createMany({
                data: updatedPids.map((employeeId) => ({ meetingId: id, employeeId, status: 'invited' })),
                skipDuplicates: true,
              })
            );
          }
        } catch { /* best-effort */ }

        /* ─── Invitation emails on edit (Meeting Invitations feature) ───
         * Newly added participants receive the invitation email; when the
         * meeting details actually changed, every CONTINUING participant
         * receives an update email (the 'update' mode is only reached when
         * details differ — a no-op re-save sends nothing). */
        let emailDelivery: Record<string, number> | undefined;
        try {
          let summary: Awaited<ReturnType<typeof sendMeetingInvitationEmails>> | undefined;
          if (newPids.length > 0) {
            summary = await sendMeetingInvitationEmails({
              db, meetingId: id, mode: 'invite', employeeIds: newPids,
              tenantId: jwtTenantId || undefined, origin: originFromRequest(request),
            });
          }
          const changedNote = meetingChanged(existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>);
          if (changedNote) {
            const continuing = updatedPids.filter((p) => !newPids.includes(p));
            if (continuing.length > 0) {
              const nowParts = await serverNowParts(request);
              const upd = await sendMeetingInvitationEmails({
                db, meetingId: id, mode: 'update', employeeIds: continuing,
                tenantId: jwtTenantId || undefined, origin: originFromRequest(request),
                changedNote, tz: nowParts.tz,
              });
              summary = summary ? mergeSummaries(summary, upd) : upd;
            }
          }
          if (summary) emailDelivery = { ...summary };
        } catch (e) {
          console.error('[meetings] invitation emails on update failed (meeting stays updated):', e instanceof Error ? e.message : e);
        }

        return json({ meeting: mapMeeting(updated as unknown as Record<string, unknown>), ...(emailDelivery ? { emailDelivery } : {}) });
      } catch (e) {
        console.error('[meetings] update meeting error:', e);
        return bad('Could not update the meeting.', 500);
      }
    }

    /* ---- delete ---- */
    if (method === 'DELETE' && id) {
      if (!canWriteMeetings) return bad('Only administrators and managers can delete meetings.', 403);
      try {
        const existing = await db.meeting.findUnique({ where: { id } });
        if (!existing) return bad('Meeting not found.', 404);
        await db.$transaction(async (tx) => {
          await tx.meetingMinutes.deleteMany({ where: { meetingId: id } });
          await tx.meetingInvitation.deleteMany({ where: { meetingId: id } });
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
      if (!canWriteMeetings) return bad('Only administrators and managers can change a meeting status.', 403);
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

        /* ─── Cancellation notice (Meeting Invitations feature) ───
         * Emailed only on the actual scheduled → cancelled TRANSITION, so
         * repeated calls with the same status never re-send. */
        if (status === 'cancelled' && String(existing.status || '') !== 'cancelled') {
          try {
            await sendMeetingInvitationEmails({
              db, meetingId: id, mode: 'cancel',
              tenantId: jwtTenantId || undefined, origin: originFromRequest(request),
            });
          } catch (e) {
            console.error('[meetings] cancellation emails failed (meeting stays cancelled):', e instanceof Error ? e.message : e);
          }
        }
        return json({ meeting: mapMeeting(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] set status error:', e);
        return bad('Could not update the status.', 500);
      }
    }

    /* ---- set attendance ---- */
    if (method === 'POST' && id && rest[1] === 'attendance') {
      if (!canWriteMeetings) return bad('Only administrators and managers can mark attendance.', 403);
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
    /* Employees browse rooms and availability read-only; reservations are
     * made by admins/managers from the Meetings module. */
    if (!canWriteMeetings) return bad('Only administrators and managers can manage room bookings.', 403);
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
    if (!canWriteMeetings) return bad('Only administrators and managers can manage meeting minutes.', 403);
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
        /* One ADMIN-authored (official) minutes record per meeting. Employee
         * submissions (employeeId set, created via /api/meetings/my/minutes)
         * are independent rows and never block the official record — and the
         * official record never overwrites them. */
        const created = await minutesWithHeal(db, async () => {
          const existing = await db.meetingMinutes.findFirst({
            where: { meetingId: data.meetingId, employeeId: null },
            select: { id: true },
          });
          if (existing) throw new Conflict409('Minutes already exist for this meeting.');
          return await db.meetingMinutes.create({ data: { ...data, employeeId: null, employeeName: null, companyId } });
        });
        return json({ minutes: mapMinutes(created as unknown as Record<string, unknown>) }, 201);
      } catch (e) {
        if (e instanceof Conflict409) return bad(e.message, 409);
        console.error('[meetings] create minutes error:', e);
        return bad('Could not save the minutes.', 500);
      }
    }

    if (method === 'PATCH' && id) {
      const data = mapInput(input);
      if (!data.summary) return bad('Summary is required.');
      try {
        const updated = await minutesWithHeal(db, async () => {
          const existing = await db.meetingMinutes.findUnique({ where: { id } });
          if (!existing) throw new NotFound404('Minutes not found.');
          return await db.meetingMinutes.update({
            where: { id },
            data: { summary: data.summary, keyPoints: data.keyPoints, decisions: data.decisions, attachments: data.attachments },
          });
        });
        return json({ minutes: mapMinutes(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        if (e instanceof NotFound404) return bad(e.message, 404);
        console.error('[meetings] update minutes error:', e);
        return bad('Could not update the minutes.', 500);
      }
    }

    if (method === 'DELETE' && id) {
      try {
        await minutesWithHeal(db, () => db.meetingMinutes.delete({ where: { id } }));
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
      if (!canWriteMeetings) return bad('Only administrators and managers can create action items.', 403);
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
      if (!canWriteMeetings) return bad('Only administrators and managers can edit action items.', 403);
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
        const existing = await db.meetingActionItem.findUnique({ where: { id } });
        if (!existing) return bad('Action item not found.', 404);
        /* Assignees may update the status of THEIR OWN items (Employee-Side
         * Meetings); anyone else needs admin/manager write access. */
        const isOwnItem = Boolean(myEmployeeId) && existing.assignedToId === myEmployeeId;
        if (!canWriteMeetings && !isOwnItem) return bad('You can only update action items assigned to you.', 403);
        const updated = await db.meetingActionItem.update({ where: { id }, data: { status } });
        return json({ actionItem: mapActionItem(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] action status error:', e);
        return bad('Could not update the status.', 500);
      }
    }

    if (method === 'DELETE' && id) {
      if (!canWriteMeetings) return bad('Only administrators and managers can delete action items.', 403);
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
        /* RBAC: admins/managers upload for any meeting/minutes. An employee
         * may attach a file ONLY to their OWN minutes submission (the record
         * is stamped employeeId at creation and ownership is re-verified on
         * every upload — the UI hides nothing the API would not allow). */
        if (!canWriteMeetings) {
          if (!minutesId || !myEmployeeId) {
            return bad('You can only upload attachments to your own minutes submissions.', 403);
          }
          const ownMinutes = await minutesWithHeal(db, () => db.meetingMinutes.findUnique({ where: { id: minutesId } }));
          if (!ownMinutes || ownMinutes.employeeId !== myEmployeeId) {
            return bad('You can only upload attachments to your own minutes submissions.', 403);
          }
        }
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
        /* Employees may only download attachments of meetings they are a
         * participant of (or the organizer) — admins/managers bypass. */
        if (!canWriteMeetings) {
          let authorized = false;
          const involvedIn = async (meetingId: string | null): Promise<boolean> => {
            if (!meetingId) return false;
            const m = await db.meeting.findUnique({ where: { id: meetingId } });
            if (!m) return false;
            const pids = parseJsonArray(m.participants).map(String);
            return pids.includes(myEmployeeId) || String(m.organizerId || '') === myEmployeeId;
          };
          authorized = await involvedIn(rec.meetingId as string | null);
          if (!authorized && rec.minutesId) {
            const mins = await minutesWithHeal(db, () => db.meetingMinutes.findUnique({ where: { id: rec.minutesId as string } }));
            if (mins) authorized = await involvedIn(mins.meetingId as string);
          }
          if (!authorized) return bad('You are not authorized to download this attachment.', 403);
        }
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
        /* RBAC: admins/managers delete any stored file. An employee may
         * delete only a file attached to their OWN minutes submission. */
        if (!canWriteMeetings) {
          if (!myEmployeeId) return bad('No employee record is associated with this account.', 403);
          const rec = await db.meetingAttachment.findUnique({ where: { id } });
          let ownMinutes = false;
          if (rec?.minutesId) {
            const mins = await minutesWithHeal(db, () => db.meetingMinutes.findUnique({ where: { id: rec.minutesId as string } }));
            ownMinutes = Boolean(mins && mins.employeeId === myEmployeeId);
          }
          if (!ownMinutes) return bad('You can only delete attachments of your own minutes submissions.', 403);
        }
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

    /* ---- create (Add Meeting Room) ---- */
    if (method === 'POST' && !id) {
      if (!isAdmin) return bad('Only administrators can add meeting rooms.', 403);
      const name = String(input.name ?? '').trim();
      if (!name) return bad('Room name is required.');
      const capacity = Number(input.capacity);
      if (!Number.isFinite(capacity) || capacity < 1) return bad('Room capacity must be at least 1.');
      const img = normalizeRoomImage(input.image);
      if (img.error) return bad(img.error);
      const facilities = sanitizeFacilities(input.facilities);
      try {
        // Room names are unique across the whole registry (a retired room
        // keeps its name in history) so records stay unambiguous.
        const dupe = await db.meetingRoom.findFirst({ where: { name }, select: { id: true } });
        if (dupe) return bad('A meeting room with this name already exists.', 409);
        const created = await db.meetingRoom.create({
          data: {
            name,
            capacity: Math.min(Math.round(capacity), 10000),
            facilities: JSON.stringify(facilities),
            image: img.image as string,
            description: String(input.description ?? '').trim(),
            location: (input.location as string)?.trim() || null,
            isActive: input.isActive === false ? false : true,
            companyId,
          },
        });
        return json({ room: mapRoom(created as unknown as Record<string, unknown>) }, 201);
      } catch (e) {
        console.error('[meetings] create room error:', e);
        return bad('Could not create the room.', 500);
      }
    }

    /* ---- edit (prefill + update any field; image '' resets to default) ---- */
    if (method === 'PATCH' && id) {
      if (!isAdmin) return bad('Only administrators can edit meeting rooms.', 403);
      try {
        const existing = await db.meetingRoom.findUnique({ where: { id } });
        if (!existing) return bad('Meeting room not found.', 404);
        const data: Record<string, unknown> = {};
        if (input.name !== undefined) {
          const name = String(input.name).trim();
          if (!name) return bad('Room name is required.');
          const dupe = await db.meetingRoom.findFirst({ where: { name, id: { not: id } }, select: { id: true } });
          if (dupe) return bad('A meeting room with this name already exists.', 409);
          data.name = name;
        }
        if (input.capacity != null) {
          const capacity = Number(input.capacity);
          if (!Number.isFinite(capacity) || capacity < 1) return bad('Room capacity must be at least 1.');
          data.capacity = Math.min(Math.round(capacity), 10000);
        }
        if (input.facilities !== undefined) data.facilities = JSON.stringify(sanitizeFacilities(input.facilities));
        if (input.image !== undefined) {
          const img = normalizeRoomImage(input.image); // '' / null → default image
          if (img.error) return bad(img.error);
          data.image = img.image as string;
        }
        if (input.description !== undefined) data.description = String(input.description ?? '').trim();
        if (input.location !== undefined) data.location = String(input.location ?? '').trim() || null;
        if (input.isActive !== undefined) data.isActive = input.isActive === true;
        if (Object.keys(data).length === 0) return bad('Nothing to update — send at least one field.');
        const updated = await db.meetingRoom.update({ where: { id }, data });
        return json({ room: mapRoom(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] update room error:', e);
        return bad('Could not update the room.', 500);
      }
    }

    /* ---- delete (upcoming activity blocks; past history retires) ---- */
    if (method === 'DELETE' && id) {
      if (!isAdmin) return bad('Only administrators can remove meeting rooms.', 403);
      try {
        const room = await db.meetingRoom.findUnique({ where: { id } });
        if (!room) return bad('Meeting room not found.', 404);

        const todayStart = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
        // Both occupancy sources count as "upcoming": explicit future
        // bookings and non-cancelled meetings that use the room.
        const upcomingBookings = await db.roomBooking.count({ where: { roomId: id, date: { gte: todayStart } } });
        const upcomingMeetings = await db.meeting.count({ where: { roomId: id, status: { not: 'cancelled' }, date: { gte: todayStart } } });
        const upcoming = upcomingBookings + upcomingMeetings;
        if (upcoming > 0) {
          return bad(
            `This room cannot be removed — it has ${upcoming} upcoming reservation${upcoming === 1 ? '' : 's'} or meeting${upcoming === 1 ? '' : 's'}. Cancel or reschedule them first.`,
            409
          );
        }

        // Any historical reference (past bookings / meetings that ever used
        // the room) → soft retire: the room leaves the bookable set but stays
        // in allRooms so existing records keep resolving to a real room.
        const historyBookings = await db.roomBooking.count({ where: { roomId: id } });
        const historyMeetings = await db.meeting.count({ where: { roomId: id } });
        if (historyBookings + historyMeetings > 0) {
          if (room.isActive) {
            const retired = await db.meetingRoom.update({ where: { id }, data: { isActive: false } });
            return json({ removed: 'retired', room: mapRoom(retired as unknown as Record<string, unknown>) });
          }
          return json({ removed: 'retired', room: mapRoom(room as unknown as Record<string, unknown>) });
        }

        // No upcoming, no history → safe hard delete.
        await db.meetingRoom.delete({ where: { id } });
        return json({ removed: 'deleted' });
      } catch (e) {
        console.error('[meetings] delete room error:', e);
        return bad('Could not remove the room.', 500);
      }
    }
  }

  /* ════════ INVITATION EMAIL MANAGEMENT (admin, Meeting Invitations) ═══
   *
   *   POST /api/meetings/invitations/resend
   *     body: { meetingId, mode?: 'resend' | 'reminder', employeeId? }
   *
   *   'resend'  — retry every FAILED invitation email of the meeting
   *               (optionally just one employee's).
   *   'reminder'— nudge the attendees who still haven't responded
   *               (status 'invited'); cooldown-guarded per invitation row
   *               so reminders can never spam attendees.
   *
   *   Admin/manager only (WRITE_ROLES) — employees get 403. Tenant
   *   isolation is inherited: `db` is already the caller's tenant DB, so
   *   only this tenant's meetings can ever be touched.
   */
  if (root === 'invitations' && rest[0] === 'resend' && method === 'POST') {
    if (!canWriteMeetings) return bad('Only administrators and managers can manage invitation emails.', 403);
    const meetingId = String(input.meetingId ?? '');
    const mode = String(input.mode ?? 'resend') === 'reminder' ? 'reminder' : 'resend';
    const employeeId = input.employeeId ? String(input.employeeId) : undefined;
    if (!meetingId) return bad('meetingId is required.');
    try {
      const meeting = await db.meeting.findUnique({ where: { id: meetingId } });
      if (!meeting) return bad('Meeting not found.', 404);
      const summary = await sendMeetingInvitationEmails({
        db,
        meetingId,
        mode,
        ...(employeeId ? { employeeIds: [employeeId] } : {}),
        tenantId: jwtTenantId || undefined,
        origin: originFromRequest(request),
      });
      const rows = await invitationsWithHeal(db, () =>
        db.meetingInvitation.findMany({ where: { meetingId } })
      );
      return json({
        summary,
        invitations: (rows as unknown as Record<string, unknown>[]).map(mapInvitation),
      });
    } catch (e) {
      console.error('[meetings] resend invitations error:', e);
      return bad('Could not resend the invitation emails.', 500, diagOf(e));
    }
  }


  /* ══════════════ EMPLOYEE-SIDE MEETINGS (/api/meetings/my/*) ══════════
   * The signed-in employee's own, participant-scoped view of the module:
   * dashboard snapshot, invitation responses, and their own action items.
   * Every query below is filtered by the caller's employee id — a non-
   * participant can never read or touch another employee's records, even
   * by forging API calls (server-enforced RBAC, not UI hiding).
   *
   *   GET  /api/meetings/my/state                      — my scoped snapshot
   *   POST /api/meetings/my/invitations                — respond (RSVP)
   *   POST /api/meetings/my/action-items/{id}/status   — own item status
   *   POST /api/meetings/my/action-items/{id}/note     — own progress note
   */
  if (root === 'my') {
    const itemId = rest[1];

    /* ---- GET my/state ---- */
    if (method === 'GET' && rest[0] === 'state') {
      try {
        if (!myEmployeeId) {
          return json({
            version: 1,
            mode: 'server',
            currentUserId: '',
            role,
            serverNow: await serverNowParts(request),
            rooms: [],
            allRooms: [],
            meetings: [],
            bookings: [],
            minutesList: [],
            actionItems: [],
            invitations: [],
            employees: [],
          });
        }
        const meetingsRaw = (await db.meeting.findMany({
          where: companyId ? { companyId } : {},
          orderBy: [{ date: 'desc' }, { startTime: 'asc' }],
        })) as unknown as Record<string, unknown>[];
        const mine = meetingsRaw.filter((m) => {
          const pids = cleanParticipantIds(parseJsonArray(m.participants));
          return pids.includes(myEmployeeId) || String(m.organizerId || '') === myEmployeeId;
        });
        const myMeetingIds = mine.map((m) => String(m.id));

        /* Seed invitation rows for my meetings (lazily, idempotently) so
         * meetings created before this feature deployed still produce
         * invitations for their participants. */
        try {
          const seeds: { meetingId: string; employeeId: string; status: string }[] = [];
          for (const m of mine) {
            for (const pid of cleanParticipantIds(parseJsonArray(m.participants))) {
              seeds.push({ meetingId: String(m.id), employeeId: pid, status: 'invited' });
            }
          }
          if (seeds.length > 0) {
            await invitationsWithHeal(db, () =>
              db.meetingInvitation.createMany({ data: seeds, skipDuplicates: true })
            );
          }
        } catch { /* best-effort */ }

        const invitationRows = myMeetingIds.length
          ? ((await invitationsWithHeal(db, () =>
              db.meetingInvitation.findMany({ where: { meetingId: { in: myMeetingIds } } })
            )) as unknown as Record<string, unknown>[])
          : [];
        const mineMeetings = mine.map(mapMeeting);
        const meetingById = new Map(mineMeetings.map((m) => [m.id as string, m]));
        const stillInvolved = (r: Record<string, unknown>): boolean => {
          const m = meetingById.get(String(r.meetingId));
          if (!m) return false;
          return m.participantIds.includes(myEmployeeId) || m.organizerId === myEmployeeId;
        };
        const myInvitations = invitationRows
          .filter((r) => String(r.employeeId) === myEmployeeId && stillInvolved(r))
          .map(mapInvitation);

        const minutesRaw = myMeetingIds.length
          ? ((await minutesWithHeal(
              db,
              () => db.meetingMinutes.findMany({
                where: { meetingId: { in: myMeetingIds } },
                orderBy: { createdAt: 'desc' },
              })
            )) as unknown as Record<string, unknown>[])
          : [];
        const actionItemsRaw = (await db.meetingActionItem.findMany({
          where: { assignedToId: myEmployeeId, ...(companyId ? { companyId } : {}) },
          orderBy: [{ dueDate: 'asc' }],
        })) as unknown as Record<string, unknown>[];

        const rooms = (await db.meetingRoom.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } })) as unknown as Record<string, unknown>[];
        const allRooms = (await db.meetingRoom.findMany({ orderBy: { name: 'asc' } })) as unknown as Record<string, unknown>[];
        const bookingsRaw = (await db.roomBooking.findMany({
          where: companyId ? { companyId } : {},
          orderBy: [{ date: 'desc' }, { startTime: 'asc' }],
        })) as unknown as Record<string, unknown>[];

        /* Colleagues involved in my meetings — labels/face piles only. */
        const involvedIds = new Set<string>();
        for (const m of mineMeetings) {
          if (m.organizerId) involvedIds.add(m.organizerId as string);
          for (const pid of m.participantIds) involvedIds.add(pid);
        }
        for (const a of actionItemsRaw) {
          if (a.assignedToId) involvedIds.add(String(a.assignedToId));
        }
        const involvedRaw = involvedIds.size
          ? ((await db.employee.findMany({
              where: { id: { in: Array.from(involvedIds) } },
              select: {
                id: true, firstName: true, lastName: true,
                designation: { select: { title: true } },
                department: { select: { name: true } },
              },
            })) as unknown as Record<string, unknown>[])
          : [];
        if (me && !involvedRaw.some((e) => String(e.id) === myEmployeeId)) involvedRaw.unshift(me);
        const employees = involvedRaw.map((e) => {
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
          role,
          serverNow: await serverNowParts(request),
          rooms: rooms.map(mapRoom),
          allRooms: allRooms.map(mapRoom),
          meetings: mineMeetings,
          bookings: bookingsRaw.map(mapBooking),
          minutesList: minutesRaw.map(mapMinutes),
          actionItems: actionItemsRaw.map(mapActionItem),
          invitations: myInvitations,
          employees,
        });
      } catch (e) {
        console.error('[meetings] GET my/state error:', e);
        return bad('Could not load your meetings.', 500, diagOf(e));
      }
    }

    /* ---- POST my/invitations: respond to MY OWN invitation ---- */
    if (method === 'POST' && rest[0] === 'invitations') {
      const meetingId = String(input.meetingId ?? '');
      const status = String(input.status ?? '');
      if (!meetingId) return bad('meetingId is required.');
      if (!INVITATION_STATUSES.includes(status)) return bad('Invitation status must be invited, accepted, declined or tentative.');
      if (!myEmployeeId) return bad('No employee record is associated with this account.', 403);
      try {
        const meeting = await db.meeting.findUnique({ where: { id: meetingId } });
        if (!meeting) return bad('Meeting not found.', 404);
        const pids = cleanParticipantIds(parseJsonArray(meeting.participants));
        const invited = pids.includes(myEmployeeId) || String(meeting.organizerId || '') === myEmployeeId;
        if (!invited) return bad('You are not a participant of this meeting.', 403);

        /* Duplicate-submission guard (Meeting Invitations): re-sending the
         * SAME response is a no-op that returns the existing row untouched —
         * the original respondedAt is preserved. A CHANGED response updates
         * the row and stamps the latest time. */
        const existing = await invitationsWithHeal(db, () =>
          db.meetingInvitation.findUnique({ where: { meetingId_employeeId: { meetingId, employeeId: myEmployeeId } } })
        );
        if (existing && String(existing.status) === status) {
          return json({ invitation: mapInvitation(existing as unknown as Record<string, unknown>) });
        }

        const respondedAt = status === 'invited' ? null : new Date();
        const row = await invitationsWithHeal(db, () =>
          db.meetingInvitation.upsert({
            where: { meetingId_employeeId: { meetingId, employeeId: myEmployeeId } },
            create: { meetingId, employeeId: myEmployeeId, status, respondedAt },
            update: { status, respondedAt },
          })
        );
        return json({ invitation: mapInvitation(row as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] respond invitation error:', e);
        return bad('Could not save your response.', 500);
      }
    }

    /* ══════════════ Employee-Side Meeting Minutes (/api/meetings/my/minutes) ══════════════
     * Any employee may submit their OWN minutes for a meeting they are
     * authorized to access (participant or organizer). Each submission is an
     * independent row stamped with Employee ID + Name + submission date; no
     * employee can ever modify or delete another employee's submission — the
     * ownership checks below run on EVERY call, so hiding buttons in the
     * frontend is never the only guard. All submissions are shared with the
     * Admin Meeting Minutes page through the same MeetingMinutes table the
     * admin state snapshot already reads (data-sharing only; no admin UI
     * logic is changed). */

    /* Shared payload parser for the employee minutes write endpoints. */
    const minutesInput = (i: Record<string, unknown>) => ({
      summary: String(i.summary ?? '').trim(),
      keyPoints: JSON.stringify((Array.isArray(i.keyPoints) ? i.keyPoints : []).map((k) => String(k).trim()).filter(Boolean)),
      decisions: JSON.stringify((Array.isArray(i.decisions) ? i.decisions : []).map((d) => String(d).trim()).filter(Boolean)),
      actionItems: JSON.stringify((Array.isArray(i.actionItems) ? i.actionItems : []).map((a) => String(a).trim()).filter(Boolean)),
      attachments: JSON.stringify(Array.isArray(i.attachments) ? i.attachments : []),
    });

    /* The submitting employee's display name (fallback to the account email). */
    const myDisplayName =
      me
        ? `${(me.firstName ?? '') as string} ${(me.lastName ?? '') as string}`.trim() || email
        : email || 'Employee';

    /* ---- POST my/minutes: submit MY OWN minutes for a meeting I attend ---- */
    if (method === 'POST' && rest[0] === 'minutes' && !itemId) {
      const meetingId = String(input.meetingId ?? '');
      const data = minutesInput(input);
      if (!meetingId) return bad('meetingId is required.');
      if (!data.summary) return bad('A meeting summary is required.');
      if (data.summary.length > 20000) return bad('The summary is too long (max 20,000 characters).');
      if (!myEmployeeId) return bad('No employee record is associated with this account.', 403);
      try {
        const meeting = await db.meeting.findUnique({ where: { id: meetingId } });
        if (!meeting) return bad('Meeting not found.', 404);
        const pids = cleanParticipantIds(parseJsonArray(meeting.participants));
        const authorized = pids.includes(myEmployeeId) || String(meeting.organizerId || '') === myEmployeeId;
        if (!authorized) return bad('You can only submit minutes for meetings you attend.', 403);
        const created = await minutesWithHeal(db, () => db.meetingMinutes.create({
          data: {
            meetingId,
            employeeId: myEmployeeId,
            employeeName: myDisplayName,
            summary: data.summary,
            keyPoints: data.keyPoints,
            decisions: data.decisions,
            actionItems: data.actionItems,
            attachments: data.attachments,
            /* Company isolation follows the MEETING the minutes belong to —
             * the submission must be visible wherever that meeting (and its
             * admin scope) is visible, not only inside the submitter's own
             * company. */
            companyId: (meeting.companyId as string) || companyId || null,
          },
        }));
        return json({ minutes: mapMinutes(created as unknown as Record<string, unknown>) }, 201);
      } catch (e) {
        console.error('[meetings] my create minutes error:', e);
        return bad('Could not save your minutes.', 500, diagOf(e));
      }
    }

    /* ---- PATCH my/minutes/{id}: edit MY OWN submission only ---- */
    if (method === 'PATCH' && rest[0] === 'minutes' && itemId) {
      const data = minutesInput(input);
      if (!data.summary) return bad('A meeting summary is required.');
      if (!myEmployeeId) return bad('No employee record is associated with this account.', 403);
      try {
        const updated = await minutesWithHeal(db, async () => {
          const existing = await db.meetingMinutes.findUnique({ where: { id: itemId } });
          if (!existing) throw new NotFound404('Minutes not found.');
          if (existing.employeeId !== myEmployeeId) {
            throw new Error('You can only edit your own minutes submissions.');
          }
          return await db.meetingMinutes.update({
            where: { id: itemId },
            data: {
              summary: data.summary,
              keyPoints: data.keyPoints,
              decisions: data.decisions,
              actionItems: data.actionItems,
              attachments: data.attachments,
            },
          });
        });
        return json({ minutes: mapMinutes(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        if (e instanceof NotFound404) return bad(e.message, 404);
        if (e instanceof Error && e.message === 'You can only edit your own minutes submissions.') {
          return bad(e.message, 403);
        }
        console.error('[meetings] my update minutes error:', e);
        return bad('Could not update your minutes.', 500);
      }
    }

    /* ---- DELETE my/minutes/{id}: delete MY OWN submission only ---- */
    if (method === 'DELETE' && rest[0] === 'minutes' && itemId) {
      if (!myEmployeeId) return bad('No employee record is associated with this account.', 403);
      try {
        await minutesWithHeal(db, async () => {
          const existing = await db.meetingMinutes.findUnique({ where: { id: itemId } });
          if (!existing) throw new NotFound404('Minutes not found.');
          if (existing.employeeId !== myEmployeeId) {
            throw new Error('You can only delete your own minutes submissions.');
          }
          await db.$transaction(async (tx) => {
            /* Stored files uploaded for this submission go with it. */
            await tx.meetingAttachment.deleteMany({ where: { minutesId: itemId } });
            await tx.meetingMinutes.delete({ where: { id: itemId } });
          });
        });
        return json({ ok: true });
      } catch (e) {
        if (e instanceof NotFound404) return bad(e.message, 404);
        if (e instanceof Error && e.message === 'You can only delete your own minutes submissions.') {
          return bad(e.message, 403);
        }
        console.error('[meetings] my delete minutes error:', e);
        return bad('Could not delete your minutes.', 500);
      }
    }

    /* ---- POST my/action-items/{id}/status: update MY OWN item ---- */
    if (method === 'POST' && rest[0] === 'action-items' && rest[2] === 'status') {
      const status = String(input.status ?? '');
      if (!['pending', 'in-progress', 'completed'].includes(status)) return bad('Invalid status.');
      if (!myEmployeeId) return bad('No employee record is associated with this account.', 403);
      try {
        const existing = await db.meetingActionItem.findUnique({ where: { id: itemId } });
        if (!existing) return bad('Action item not found.', 404);
        if (existing.assignedToId !== myEmployeeId) return bad('You can only update action items assigned to you.', 403);
        const updated = await db.meetingActionItem.update({ where: { id: itemId }, data: { status } });
        return json({ actionItem: mapActionItem(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] my action status error:', e);
        return bad('Could not update the status.', 500);
      }
    }

    /* ---- POST my/action-items/{id}/note: append a progress note ---- */
    if (method === 'POST' && rest[0] === 'action-items' && rest[2] === 'note') {
      const note = String(input.note ?? '').trim();
      if (!note) return bad('A progress note text is required.');
      if (note.length > 1000) return bad('Progress notes are limited to 1000 characters.');
      if (!myEmployeeId) return bad('No employee record is associated with this account.', 403);
      try {
        const existing = await db.meetingActionItem.findUnique({ where: { id: itemId } });
        if (!existing) return bad('Action item not found.', 404);
        if (existing.assignedToId !== myEmployeeId) return bad('You can only update action items assigned to you.', 403);
        const notes = parseJsonArray(existing.progressNotes) as Record<string, unknown>[];
        notes.push({ note, at: nowIso(), byId: myEmployeeId });
        const updated = await db.meetingActionItem.update({
          where: { id: itemId },
          data: { progressNotes: JSON.stringify(notes) },
        });
        return json({ actionItem: mapActionItem(updated as unknown as Record<string, unknown>) });
      } catch (e) {
        console.error('[meetings] my action note error:', e);
        return bad('Could not save the progress note.', 500);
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

/** Shared entry used by the catch-all route AND the literal route files. */
export async function meetingsDispatch(request: Request, method: string, path: string[]): Promise<Response> {
  return dispatch(request, method, path);
}

export const meetingsCorsHeaders = CORS;
