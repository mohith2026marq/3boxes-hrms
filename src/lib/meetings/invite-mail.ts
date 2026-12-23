/* =========================================================================
 * 3Boxes HRMS — Meetings Module · automatic invitation emails
 * -------------------------------------------------------------------------
 * Automatic Meeting Invitation emails for the Meetings module.
 *
 * Called from the meetings API (src/lib/meetings/api.ts) AFTER a meeting is
 * successfully saved / updated / cancelled — never before, and never in the
 * save path itself (a send failure can never roll back a scheduled meeting).
 *
 * Everything reuses the existing infrastructure:
 *   • sendEmail()            — the app's global email service (Resend → SMTP)
 *   • MeetingInvitation rows  — per (meeting, employee) RSVP records that
 *                               already exist; this module only ADDS delivery
 *                               tracking columns on those rows
 *   • createNotification()   — the app's existing in-app notification table
 *   • Employee.email          — the official email registered in Employee
 *                               Management (retrieved dynamically, never
 *                               hardcoded)
 *
 * Delivery tracking, per invitation row:
 *   emailStatus        pending → sent | failed
 *   emailSentAt        set on success
 *   lastEmailAttemptAt every attempt
 *   emailError         last failure reason (truncated)
 *   reminderSentAt     last reminder email (cooldown-guarded)
 *
 * Duplicate-prevention rules:
 *   • 'invite'   only rows whose emailStatus is still pending/null — a
 *                re-save of the same meeting never re-emails anyone
 *   • 'update'   only invoked by the API when meeting details actually
 *                changed, and only for participants that existed before
 *   • 'cancel'   only invoked on the scheduled → cancelled transition
 *   • 'reminder' only rows still 'invited' (no RSVP yet) AND outside the
 *                reminder cooldown (MEETING_REMINDER_COOLDOWN_MIN, default
 *                240 minutes)
 *   • 'resend'   only rows with emailStatus 'failed' — the admin retry path
 * ======================================================================= */
import { sendEmail } from '@/lib/email';
import { fmtDate, fmtRange, durationLabel, weekday } from './utils';

/** Reminder cooldown (minutes). Default 4h; override via env for tuning. */
const REMINDER_COOLDOWN_MIN = Number(process.env.MEETING_REMINDER_COOLDOWN_MIN || 240);

export type InviteMailMode = 'invite' | 'update' | 'cancel' | 'reminder' | 'resend';

export interface SendInvitationsOpts {
  /** Tenant DB client the meeting lives on (from the meetings dispatch). */
  db: unknown;
  meetingId: string;
  mode: InviteMailMode;
  /** Restrict to these Employee ids (e.g. only newly added participants). */
  employeeIds?: string[];
  /** JWT tenantId — used for the in-app Notification + tenant branding. */
  tenantId?: string;
  /** Absolute app origin, e.g. https://3boxeshrms.com — for email buttons. */
  origin: string;
  /** Short human note of what changed (update mode only). */
  changedNote?: string;
  /** Company timezone label for the time row (best-effort). */
  tz?: string;
}

export interface DeliverySummary {
  attempted: number;
  sent: number;
  failed: number;
  pending: number;
  skipped: number;
}

type Row = Record<string, unknown>;

/* ─────────────────────────── small local helpers ───────────────────────── */

function clean(s: unknown): string {
  return String(s ?? '').trim();
}

/** Is a REAL email provider configured? When neither Resend nor SMTP is set,
 * sendEmail() falls back to a console log and reports success — that must
 * NOT be recorded as 'sent' (the attendee would never receive anything).
 * Such attempts stay 'pending' with a clear configuration note instead. */
function emailProviderConfigured(): boolean {
  const resendKey = process.env.RESEND_API_KEY;
  const resendUsable =
    resendKey &&
    !resendKey.trim().startsWith('[') &&
    !/^(set|your|placeholder|xxx|changeme|test)_/i.test(resendKey.trim());
  if (resendUsable) return true;
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USERNAME && process.env.SMTP_PASSWORD);
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Parse the participants JSON column on a Meeting row. */
function participantsOf(meeting: Row): string[] {
  try {
    const raw = meeting.participants ? JSON.parse(String(meeting.participants)) : [];
    if (!Array.isArray(raw)) return [];
    return raw.map(String).filter((p) => p && p !== 'null' && p !== 'undefined');
  } catch {
    return [];
  }
}

/* ───────────────────────────── the branded email ──────────────────────── */

interface MailFacts {
  brand: string;
  attendeeName: string;
  title: string;
  description: string;
  dateLabel: string;
  timeLabel: string;
  duration: string;
  organizerName: string;
  location: string;
  joinLink: string | null;
  origin: string;
  meetingId: string;
  mode: InviteMailMode;
  changedNote?: string;
  tz?: string;
}

const BRAND_BLUE = '#1d4ed8';
const BRAND_SOFT = '#eef4ff';
const FONT = '-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif';

function inviteHtml(f: MailFacts): string {
  const banner =
    f.mode === 'cancel'
      ? { bg: '#fdf2f2', fg: '#b91c1c', label: 'This meeting has been cancelled' }
      : f.mode === 'update'
      ? { bg: '#fff8ec', fg: '#92600a', label: 'Meeting details updated' }
      : f.mode === 'reminder'
      ? { bg: BRAND_SOFT, fg: BRAND_BLUE, label: 'Reminder — your response is awaited' }
      : { bg: BRAND_SOFT, fg: BRAND_BLUE, label: 'You are invited to a meeting' };

  const rows: [string, string][] = [
    ['Date', `${f.dateLabel}${f.tz ? ` (${f.tz} time)` : ''}`],
    ['Time', `${f.timeLabel} · ${f.duration}`],
    ['Organizer', f.organizerName],
    ['Location', f.location],
  ];

  /* Accept / Reject point at the app, where the signed-in employee's own
   * invitation is updated after authentication — no tokens or credentials
   * are embedded in the email itself. */
  const actions =
    f.mode === 'cancel'
      ? ''
      : `<tr><td colspan="2" style="padding:18px 22px 6px;text-align:center">
           <p style="margin:0 0 12px;font-size:13px;color:#475569;font-family:${FONT}">Please respond to this invitation:</p>
           <span style="display:inline-block">
             <a href="${esc(`${f.origin}/my-meetings?invite=${f.meetingId}&action=accept`)}" style="display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;font:600 13px/1 ${FONT};padding:11px 22px;border-radius:8px">Accept Invitation</a>
           </span>
           <span style="display:inline-block;margin-left:10px">
             <a href="${esc(`${f.origin}/my-meetings?invite=${f.meetingId}&action=reject`)}" style="display:inline-block;background:#ffffff;color:#b91c1c;border:1px solid #f0b4b0;text-decoration:none;font:600 13px/1 ${FONT};padding:11px 22px;border-radius:8px">Reject Invitation</a>
           </span>
           <p style="margin:12px 0 0;font-size:11.5px;color:#94a3b8;font-family:${FONT}">You will be asked to sign in to 3Boxes HRMS first — your response is always authenticated and applied to your own invitation only.</p>
         </td></tr>`;

  const joinCard = f.joinLink
    ? `<tr><td colspan="2" style="padding:4px 22px 14px">
         <div style="background:${BRAND_SOFT};border:1px solid #c9dcfb;border-radius:10px;padding:14px">
           <div style="font:700 13px/1.2 ${FONT};color:${BRAND_BLUE}">Join the meeting</div>
           <div style="margin:7px 0 10px;font-size:12px;color:#1e40af;word-break:break-all">${esc(f.joinLink)}</div>
           <a href="${esc(f.joinLink)}" style="display:inline-block;background:${BRAND_BLUE};color:#fff;text-decoration:none;font:600 12.5px/1 ${FONT};padding:9px 16px;border-radius:7px">Open join link</a>
         </div>
       </td></tr>`
    : '';

  const detailRows = rows
    .map(
      ([k, v]) => `<tr>
        <td style="padding:9px 14px;font:600 11.5px/1.3 ${FONT};color:#64748b;width:96px;border-bottom:1px solid #f1f4f9">${esc(k)}</td>
        <td style="padding:9px 14px;font:500 12.5px/1.35 ${FONT};color:#0f172a;border-bottom:1px solid #f1f4f9">${esc(v)}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f4f6fa">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fa;padding:22px 0">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5eaf2">
        <tr><td style="background:${BRAND_BLUE};padding:20px 24px">
          <div style="font:800 17px/1.1 ${FONT};color:#fff;letter-spacing:.2px">${esc(f.brand)} · 3Boxes HRMS</div>
          <div style="font:400 11.5px/1.4 ${FONT};color:#dbe6ff;margin-top:4px">People · Process · Technology</div>
        </td></tr>
        <tr><td style="padding:16px 22px 0">
          <div style="background:${banner.bg};color:${banner.fg};border-radius:8px;padding:8px 12px;font:700 12px/1.3 ${FONT}">${esc(banner.label)}</div>
        </td></tr>
        <tr><td style="padding:18px 22px 8px">
          <div style="font:800 17px/1.25 ${FONT};color:#0f172a">${esc(f.title)}</div>
          <div style="font:400 12.5px/1.6 ${FONT};color:#475569;margin-top:4px">Hi ${esc(f.attendeeName)},</div>
          ${f.description ? `<div style="font:400 12.5px/1.6 ${FONT};color:#475569;margin-top:8px">${esc(f.description)}</div>` : ''}
          ${f.changedNote ? `<div style="font:400 12.5px/1.6 ${FONT};color:#92600a;margin-top:8px">Update: ${esc(f.changedNote)}</div>` : ''}
        </td></tr>
        <tr><td style="padding:10px 22px 0">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #eef1f7;border-radius:10px">
            ${detailRows}
          </table>
        </td></tr>
        ${joinCard}
        ${actions}
        <tr><td style="padding:14px 22px 20px;text-align:center">
          <a href="${esc(`${f.origin}/my-meetings?invite=${f.meetingId}`)}" style="color:${BRAND_BLUE};font:600 12px/1 ${FONT};text-decoration:none">View this meeting in 3Boxes HRMS →</a>
        </td></tr>
        <tr><td style="background:#f8fafc;border-top:1px solid #eef1f7;padding:13px 22px">
          <div style="font:400 10.5px/1.5 ${FONT};color:#94a3b8">
            Sent by ${esc(f.brand)} through 3Boxes HRMS. This invitation was addressed to ${esc(f.attendeeName)} — responses are recorded for your own invitation only.
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/* ─────────────────────────── the sending engine ───────────────────────── */

interface LoadedContext {
  meeting: Row;
  organizerName: string;
  roomName: string | null;
  brand: string;
  employees: Map<string, { name: string; email: string; userId: string | null }>;
}

/** Best-effort tenant brand name via the platform DB (falls back silently). */
async function tenantBrand(tenantId?: string): Promise<string> {
  if (!tenantId) return '3Boxes HRMS';
  try {
    const { getPlatformDb } = await import('@/lib/tenant-db');
    const tenant = (await getPlatformDb().tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    })) as Row | null;
    const name = clean(tenant?.name);
    return name || '3Boxes HRMS';
  } catch {
    return '3Boxes HRMS';
  }
}

async function loadContext(db: unknown, meetingId: string, tenantId?: string): Promise<LoadedContext | null> {
  const d = db as {
    meeting: { findUnique: (a: unknown) => Promise<Row | null> };
    employee: { findMany: (a: unknown) => Promise<Row[]> };
    meetingRoom: { findUnique: (a: unknown) => Promise<Row | null> };
    user: { findUnique: (a: unknown) => Promise<Row | null> };
  };
  const meeting = await d.meeting.findUnique({ where: { id: meetingId } });
  if (!meeting) return null;

  /* Organizer display name: Employee row first; 'user:<id>' synthetic ids
   * (admin accounts without an Employee record) resolve through User. */
  const organizerId = clean(meeting.organizerId);
  let organizerName = '';
  if (organizerId) {
    if (organizerId.startsWith('user:')) {
      try {
        const user = await d.user.findUnique({
          where: { id: organizerId.slice(5) },
          select: { name: true, email: true },
        });
        organizerName = clean(user?.name) || clean(user?.email);
      } catch {
        /* keep blank */
      }
    } else {
      const org = await d.employee.findFirst({
        where: { id: organizerId },
        select: { firstName: true, lastName: true, email: true },
      });
      organizerName = `${clean(org?.firstName)} ${clean(org?.lastName)}`.trim() || clean(org?.email);
    }
  }

  const roomId = clean(meeting.roomId);
  let roomName: string | null = null;
  if (roomId) {
    try {
      const room = await d.meetingRoom.findUnique({ where: { id: roomId }, select: { name: true } });
      roomName = clean(room?.name) || null;
    } catch {
      roomName = null;
    }
  }

  /* Official emails + display names of every participant — retrieved
   * dynamically from Employee Management; never hardcoded. */
  const pids = participantsOf(meeting);
  const employees = new Map<string, { name: string; email: string; userId: string | null }>();
  if (pids.length > 0) {
    try {
      const rows = await d.employee.findMany({
        where: { id: { in: pids } },
        select: { id: true, firstName: true, lastName: true, email: true, userId: true },
      });
      for (const e of rows) {
        const name = `${clean(e.firstName)} ${clean(e.lastName)}`.trim() || clean(e.email) || 'Team Member';
        employees.set(String(e.id), { name, email: clean(e.email), userId: e.userId ? String(e.userId) : null });
      }
    } catch {
      /* employees unreachable — invitation rows still get honest errors */
    }
  }

  return { meeting, organizerName: organizerName || 'Organizer', roomName, brand: await tenantBrand(tenantId), employees };
}

function locationLabel(meeting: Row, roomName: string | null): string {
  const type = clean(meeting.type) || 'online';
  if (type === 'online') return 'Online meeting';
  if (type === 'hybrid') return roomName ? `${roomName} + online` : 'Online + in person';
  return roomName || 'In person';
}

function changedLabel(existing: Row, updated: Row): string | null {
  const parts: string[] = [];
  if (String(existing.date || '') !== String(updated.date || '')) parts.push('date');
  if (String(existing.startTime || '') !== String(updated.startTime || '') || String(existing.endTime || '') !== String(updated.endTime || '')) parts.push('time');
  if (String(existing.title || '') !== String(updated.title || '')) parts.push('title');
  if (String(existing.roomId || '') !== String(updated.roomId || '')) parts.push('room');
  if (String(existing.meetingLink || '') !== String(updated.meetingLink || '')) parts.push('join link');
  if (parts.length === 0) return null;
  return `The meeting ${parts.join(', ')} changed — please review the details below.`;
}

/** In-app notification per attendee (existing Notification infra). Fire-and-forget. */
async function notifyAttendees(
  db: unknown,
  tenantId: string | undefined,
  employeeIds: string[],
  context: LoadedContext,
  mode: InviteMailMode,
): Promise<void> {
  if (!tenantId || (mode !== 'invite' && mode !== 'update' && mode !== 'cancel' && mode !== 'reminder')) return;
  try {
    const { createNotification } = await import('@/lib/notifications');
    const title = clean(context.meeting.title) || 'Meeting';
    const when = `${fmtDate(String(context.meeting.date).slice(0, 10))}, ${fmtRange(clean(context.meeting.startTime), clean(context.meeting.endTime))}`;
    const text =
      mode === 'cancel'
        ? `A meeting you were invited to has been cancelled: ${title} (${when}).`
        : mode === 'update'
        ? `Meeting updated: ${title} — now ${when}.`
        : mode === 'reminder'
        ? `Reminder: please respond to the invitation for ${title} (${when}).`
        : `You have been invited to a meeting: ${title} (${when}).`;
    for (const pid of employeeIds) {
      const emp = context.employees.get(pid);
      if (!emp?.userId) continue; // no linked login → skip in-app notification
      await createNotification({
        tenantId,
        userId: emp.userId,
        title: mode === 'invite' ? 'New meeting invitation' : mode === 'cancel' ? 'Meeting cancelled' : mode === 'update' ? 'Meeting updated' : 'Meeting reminder',
        message: text,
        type: 'info',
        category: 'workflow',
        link: '/my-meetings',
      });
    }
  } catch {
    /* best-effort only */
  }
}

/**
 * Send invitation/update/cancel/reminder/resend emails for one meeting and
 * record the per-attendee delivery status on the invitation rows.
 * NEVER throws — the meeting itself has already been saved and must stay.
 */
export async function sendMeetingInvitationEmails(opts: SendInvitationsOpts): Promise<DeliverySummary> {
  const summary: DeliverySummary = { attempted: 0, sent: 0, failed: 0, pending: 0, skipped: 0 };
  try {
    const d = opts.db as {
      meetingInvitation: {
        findMany: (a: unknown) => Promise<Row[]>;
        update: (a: unknown) => Promise<Row>;
      };
    };

    const context = await loadContext(opts.db, opts.meetingId, opts.tenantId);
    if (!context) return summary;
    const { meeting, employees } = context;

    let rows = await d.meetingInvitation.findMany({ where: { meetingId: opts.meetingId } });
    if (opts.employeeIds && opts.employeeIds.length > 0) {
      const want = new Set(opts.employeeIds);
      rows = rows.filter((r) => want.has(String(r.employeeId)));
    }

    /* Per-mode duplicate guards (see header comment). */
    const now = Date.now();
    const cooldownMs = (Number.isFinite(REMINDER_COOLDOWN_MIN) && REMINDER_COOLDOWN_MIN > 0 ? REMINDER_COOLDOWN_MIN : 240) * 60_000;
    const targets: Row[] = [];
    for (const r of rows) {
      const emailStatus = clean(r.emailStatus) || 'pending';
      switch (opts.mode) {
        case 'invite':
          if (emailStatus === 'pending' || !emailStatus) targets.push(r);
          break;
        case 'update':
        case 'cancel':
          targets.push(r);
          break;
        case 'resend':
          if (emailStatus === 'failed') targets.push(r);
          break;
        case 'reminder': {
          if (clean(r.status) !== 'invited') break; // only non-responders
          if (emailStatus === 'failed') break; // never got it — resend instead
          const last = r.reminderSentAt ? new Date(r.reminderSentAt as Date).getTime() : 0;
          if (last && now - last < cooldownMs) break; // cooldown
          targets.push(r);
          break;
        }
      }
      if (!targets.includes(r)) summary.skipped++;
    }
    if (targets.length === 0) return summary;

    const attendeeIds = targets.map((r) => String(r.employeeId));

    /* Build + send each email, then persist the delivery outcome. */
    for (const r of targets) {
      const employeeId = String(r.employeeId);
      const emp = employees.get(employeeId);
      const attendeeName = emp?.name || 'Team Member';
      const officialEmail = emp?.email || '';
      summary.attempted++;

      if (!officialEmail) {
        /* No official email on record — an honest 'failed' with the reason. */
        try {
          await d.meetingInvitation.update({
            where: { id: String(r.id) },
            data: {
              emailStatus: 'failed',
              lastEmailAttemptAt: new Date(),
              emailError: 'No official email on record for this employee',
            },
          });
        } catch {
          /* best-effort */
        }
        summary.failed++;
        continue;
      }

      const facts: MailFacts = {
        brand: context.brand,
        attendeeName,
        title: clean(meeting.title) || 'Meeting',
        description: clean(meeting.agenda) || clean(meeting.description),
        dateLabel: `${weekday(String(meeting.date).slice(0, 10))}, ${fmtDate(String(meeting.date).slice(0, 10))}`,
        timeLabel: fmtRange(clean(meeting.startTime), clean(meeting.endTime)),
        duration: durationLabel(clean(meeting.startTime), clean(meeting.endTime)),
        organizerName: context.organizerName,
        location: locationLabel(meeting, context.roomName),
        joinLink: clean(meeting.meetingLink) || null,
        origin: opts.origin,
        meetingId: opts.meetingId,
        mode: opts.mode,
        changedNote: opts.changedNote,
        tz: opts.tz,
      };

      const subjectTag =
        opts.mode === 'cancel' ? '[Cancelled]' : opts.mode === 'update' ? '[Updated]' : opts.mode === 'reminder' ? '[Reminder]' : 'Invitation';
      const subject = `${subjectTag}: ${facts.title} — ${facts.dateLabel}`;

      let outcome: 'sent' | 'failed' | 'pending';
      let error: string | null = null;
      try {
        if (!emailProviderConfigured()) {
          /* No real provider: log the email locally so the flow is visible,
           * but record the HONEST 'pending' state (not 'sent'). */
          console.log(`[MeetingInvitation] (no provider configured — logged only) To: ${officialEmail} | Subject: ${subject}`);
          outcome = 'pending';
          error = 'Email provider not configured (set RESEND_API_KEY or SMTP_HOST/SMTP_USERNAME/SMTP_PASSWORD)';
        } else {
          const res = await sendEmail({ to: officialEmail, subject, html: inviteHtml(facts) });
          if (res.success && !res.usedFallbackFrom) {
            outcome = 'sent';
          } else if (res.success && res.usedFallbackFrom) {
            /* Resend sandbox actually accepted it, but delivery only reaches
             * the Resend account holder — keep it honest as 'pending'. */
            outcome = 'pending';
            error = res.sandboxWarning ? String(res.sandboxWarning).slice(0, 240) : 'Sent via Resend sandbox — real recipient may not have received it';
          } else {
            outcome = 'failed';
            error = res.error ? String(res.error).slice(0, 240) : 'Email delivery failed';
          }
        }
      } catch (e) {
        outcome = 'failed';
        error = (e instanceof Error ? e.message : String(e)).slice(0, 240);
      }

      try {
        await d.meetingInvitation.update({
          where: { id: String(r.id) },
          data: {
            emailStatus: outcome,
            lastEmailAttemptAt: new Date(),
            ...(outcome === 'sent' ? { emailSentAt: new Date(), emailError: null } : {}),
            ...(outcome !== 'sent' ? { emailError: error } : {}),
            ...(opts.mode === 'reminder' ? { reminderSentAt: new Date() } : {}),
          },
        });
      } catch {
        /* best-effort: delivery happened, the tracking update can be retried by resend */
      }
      if (outcome === 'sent') summary.sent++;
      else if (outcome === 'failed') summary.failed++;
      else summary.pending++;
    }

    /* In-app notifications for the same set of attendees. */
    await notifyAttendees(opts.db, opts.tenantId, attendeeIds, context, opts.mode);
    return summary;
  } catch (e) {
    console.error('[MeetingInvitation] sendMeetingInvitationEmails error:', e instanceof Error ? e.message : e);
    return summary;
  }
}

/** Compare helper for the update path: which detail fields changed. */
export function meetingChanged(existing: Row, updated: Row): string | null {
  return changedLabel(existing, updated);
}

/** Resolve the absolute app origin from a request (Vercel-safe). */
export function originFromRequest(request: Request): string {
  const h = new Headers(request.headers);
  const forwardedProto = h.get('x-forwarded-proto');
  const host = h.get('x-forwarded-host') || h.get('host');
  if (host) return `${forwardedProto || 'https'}://${host}`;
  return process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://3boxeshrms.com';
}
