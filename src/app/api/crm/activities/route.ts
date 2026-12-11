import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { getCompanyFilter } from '@/lib/companyScope';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

/* ───────────────────────────────────────────────────────────────
   3Boxes HRMS — CRM Activities API (REAL persistence)

   GET  /api/crm/activities?search&type&status&contact&page&limit
        → { activities, total, page, limit, totalPages, stats }
   POST /api/crm/activities (admin/HR roles) → 201 { activity, message }

   Rows live in the CrmActivity table (`title` → `subject`, `date`+`time`
   → `dueAt`). Status is derived: completed when completedAt is stamped,
   scheduled when dueAt lies in the future, pending otherwise. `contact`/
   `deal` free text is resolved to contactId/dealId where possible.
   ─────────────────────────────────────────────────────────────── */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const WRITE_ROLES = ['super_admin', 'tenant_admin', 'ceo', 'admin', 'company_hr_admin', 'hr_admin', 'hrhead', 'recruitmenthead', 'recruiter', 'recruiter_admin'];

type Db = Awaited<ReturnType<typeof getDb>>;

function json(data: unknown, status = 200) {
  return NextResponse.json(data as Record<string, unknown>, { status, headers: CORS });
}

async function requireUser(request: Request): Promise<{ userId: string; role: string; email: string } | null> {
  const token = getTokenFromHeaders(request);
  if (!token) return null;
  const decoded = await verifyToken(token);
  if (!decoded || !decoded.userId) return null;
  return {
    userId: String(decoded.userId),
    role: String((decoded as { role?: string }).role || 'employee'),
    email: String((decoded as { email?: string }).email || ''),
  };
}

function scopedCompanyId(companyFilter: Record<string, unknown> | null): string | undefined {
  if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
    return companyFilter.companyId;
  }
  return undefined;
}

/* ── date/time helpers (UTC in = UTC out, so 'YYYY-MM-DD' round-trips) ── */

/** 'YYYY-MM-DD' (+ optional 'h:mm am/pm') → Date; null when unparseable. */
function parseDueAt(dateStr: unknown, timeStr: unknown): Date | null {
  const d = String(dateStr || '').slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return null;
  let hh = 0;
  let mm = 0;
  const t = String(timeStr || '').trim();
  const tm = /^(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?$/i.exec(t);
  if (tm) {
    hh = parseInt(tm[1], 10);
    mm = parseInt(tm[2], 10);
    const ap = (tm[3] || '').replace(/[.\s]/g, '').toLowerCase();
    if (ap === 'pm' && hh < 12) hh += 12;
    if (ap === 'am' && hh === 12) hh = 0;
  }
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], hh, mm, 0));
}

/** Date → 'h:mm am/pm' ('' when the dueAt carries no time-of-day). */
function formatTime(dt: Date): string {
  const h = dt.getUTCHours();
  const m = dt.getUTCMinutes();
  if (h === 0 && m === 0 && dt.getUTCSeconds() === 0) return '';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function isoDate(dt: Date | null | undefined): string {
  return dt ? new Date(dt).toISOString().slice(0, 10) : '';
}

/* ── resolvers ── */

async function resolveContactId(db: Db, contactText: unknown): Promise<string | null> {
  const t = String(contactText || '').trim();
  if (!t) return null;
  const byEmail = await db.crmContact.findFirst({
    where: { email: { equals: t, mode: 'insensitive' } },
    select: { id: true },
  });
  if (byEmail) return byEmail.id;
  const parts = t.split(/\s+/);
  const nameWhere: Prisma.CrmContactWhereInput =
    parts.length > 1
      ? { AND: [{ firstName: { equals: parts[0], mode: 'insensitive' } }, { lastName: { equals: parts.slice(1).join(' '), mode: 'insensitive' } }] }
      : { OR: [{ firstName: { equals: t, mode: 'insensitive' } }, { lastName: { equals: t, mode: 'insensitive' } }] };
  const byName = await db.crmContact.findFirst({ where: nameWhere, select: { id: true } });
  return byName?.id || null;
}

async function resolveDealId(db: Db, dealText: unknown): Promise<string | null> {
  const t = String(dealText || '').trim();
  if (!t) return null;
  const byName = await db.crmDeal.findFirst({
    where: { name: { equals: t, mode: 'insensitive' } },
    select: { id: true },
  });
  return byName?.id || null;
}

async function resolveCallerEmployee(db: Db, user: { userId: string; email: string }) {
  try {
    let emp = user.userId
      ? await db.employee.findFirst({
          where: { userId: user.userId },
          select: { id: true, firstName: true, lastName: true, companyId: true },
        })
      : null;
    if (!emp && user.email) {
      emp = await db.employee.findFirst({
        where: { email: user.email },
        select: { id: true, firstName: true, lastName: true, companyId: true },
      });
    }
    return emp;
  } catch {
    return null;
  }
}

/* ── row mapping (DB row → page-facing activity shape) ── */

type ActivityRow = Prisma.CrmActivityGetPayload<{
  include: {
    contact: { select: { firstName: true; lastName: true } };
    deal: { select: { name: true } };
    employee: { select: { firstName: true; lastName: true } };
  };
}>;

function statusFor(a: { completedAt: Date | null; dueAt: Date | null }): 'completed' | 'scheduled' | 'pending' {
  if (a.completedAt) return 'completed';
  if (a.dueAt && new Date(a.dueAt).getTime() > Date.now()) return 'scheduled';
  return 'pending';
}

function mapActivity(a: ActivityRow, fallbackCreator: string) {
  return {
    id: a.id,
    type: a.type,
    title: a.subject,
    description: a.description || '',
    contact: a.contact ? `${a.contact.firstName} ${a.contact.lastName || ''}`.trim() : '',
    deal: a.deal?.name || '',
    date: isoDate(a.dueAt) || isoDate(a.createdAt),
    time: a.dueAt ? formatTime(new Date(a.dueAt)) : '',
    duration: '', // no duration column in the fixed schema
    status: statusFor(a),
    outcome: a.outcome || '',
    createdBy: a.employee ? `${a.employee.firstName} ${a.employee.lastName || ''}`.trim() || fallbackCreator : fallbackCreator,
    createdAt: isoDate(a.createdAt),
  };
}

const ACTIVITY_INCLUDE = {
  contact: { select: { firstName: true, lastName: true } },
  deal: { select: { name: true } },
  employee: { select: { firstName: true, lastName: true } },
} as const;

export async function OPTIONS() {
  return NextResponse.json({}, { headers: CORS });
}

export async function GET(request: Request) {
  const db = await getDb(request);
  try {
    const user = await requireUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);

    const companyFilter = await getCompanyFilter(request);
    if (companyFilter === null) return json({ error: 'Unauthorized' }, 401);
    const companyId = scopedCompanyId(companyFilter);

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get('search') || '').trim();
    const type = searchParams.get('type') || 'all';
    const status = searchParams.get('status') || 'all';
    const contact = (searchParams.get('contact') || '').trim();
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const conds: Prisma.CrmActivityWhereInput[] = [];
    if (companyId) conds.push({ companyId });
    if (search) {
      conds.push({
        OR: [
          { subject: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          { contact: { OR: [{ firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }] } },
        ],
      });
    }
    if (type !== 'all') conds.push({ type: String(type) });
    if (status === 'completed') {
      conds.push({ completedAt: { not: null } });
    } else if (status === 'scheduled') {
      conds.push({ completedAt: null, dueAt: { gt: new Date() } });
    } else if (status === 'pending') {
      conds.push({ completedAt: null, OR: [{ dueAt: null }, { dueAt: { lte: new Date() } }] });
    }
    if (contact) {
      const contactId = await resolveContactId(db, contact);
      conds.push(contactId ? { contactId } : { id: '__no_match__' });
    }
    const where: Prisma.CrmActivityWhereInput = conds.length ? { AND: conds } : {};

    const statsWhere: Prisma.CrmActivityWhereInput = companyId ? { companyId } : {};

    const [rows, total, statRows] = await Promise.all([
      db.crmActivity.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: ACTIVITY_INCLUDE,
      }),
      db.crmActivity.count({ where }),
      db.crmActivity.findMany({
        where: statsWhere,
        select: { type: true, completedAt: true, dueAt: true },
      }),
    ]);

    const activities = rows.map((a) => mapActivity(a, user.email || 'Current User'));

    const stats = {
      total: statRows.length,
      calls: statRows.filter((a) => a.type === 'call').length,
      emails: statRows.filter((a) => a.type === 'email').length,
      meetings: statRows.filter((a) => a.type === 'meeting').length,
      tasks: statRows.filter((a) => a.type === 'task').length,
      notes: statRows.filter((a) => a.type === 'note').length,
      completed: statRows.filter((a) => statusFor(a) === 'completed').length,
      pending: statRows.filter((a) => statusFor(a) === 'pending').length,
      scheduled: statRows.filter((a) => statusFor(a) === 'scheduled').length,
    };

    return json({
      activities,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      stats,
    });
  } catch (error) {
    console.error('CRM Activities GET error:', error);
    return json({ error: 'Failed to fetch activities' }, 500);
  }
}

export async function POST(request: Request) {
  const db = await getDb(request);
  try {
    const user = await requireUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!WRITE_ROLES.includes(user.role)) {
      return json({ error: 'You do not have permission to create CRM activities' }, 403);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { type, title, description, contact, deal, date, time, outcome, status } = body as Record<string, unknown>;

    if (!title || !date) {
      return json({ error: 'Title and date are required' }, 400);
    }
    const dueAt = parseDueAt(date, time);
    if (!dueAt) {
      return json({ error: 'A valid date (YYYY-MM-DD) is required' }, 400);
    }

    // companyId: requester scope wins, else explicit body/query value,
    // else the caller's own employee company.
    const companyFilter = await getCompanyFilter(request);
    const me = await resolveCallerEmployee(db, user);
    let resolvedCompanyId: string | undefined;
    const scopedId = scopedCompanyId(companyFilter);
    if (scopedId) {
      resolvedCompanyId = scopedId;
    } else if (typeof body.companyId === 'string' && body.companyId) {
      resolvedCompanyId = body.companyId;
    } else {
      resolvedCompanyId = new URL(request.url).searchParams.get('companyId') || me?.companyId || undefined;
    }

    const [contactId, dealId] = await Promise.all([resolveContactId(db, contact), resolveDealId(db, deal)]);

    const completedAt = status === 'completed' ? new Date() : null;

    const activity = await db.crmActivity.create({
      data: {
        type: type ? String(type) : 'note',
        subject: String(title).trim(),
        description: description ? String(description) : null,
        outcome: outcome ? String(outcome) : null,
        dueAt,
        completedAt,
        contactId,
        dealId,
        employeeId: me?.id || null,
        companyId: resolvedCompanyId,
      },
      include: ACTIVITY_INCLUDE,
    });

    return json({ activity: mapActivity(activity, me ? `${me.firstName} ${me.lastName || ''}`.trim() : user.email || 'Current User'), message: 'Activity created successfully' }, 201);
  } catch (error) {
    console.error('CRM Activities POST error:', error);
    return json({ error: 'Failed to create activity' }, 500);
  }
}
