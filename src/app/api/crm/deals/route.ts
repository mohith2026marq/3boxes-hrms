import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { getCompanyFilter } from '@/lib/companyScope';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

/* ───────────────────────────────────────────────────────────────
   3Boxes HRMS — CRM Deals API (REAL persistence)

   GET  /api/crm/deals?search&stage&owner&page&limit
        → { deals, total, page, limit, totalPages, stats }
   POST /api/crm/deals (admin/HR roles) → 201 { deal, message }

   Rows live in the CrmDeal table (`value` → `amount`, `closeDate` →
   `expectedCloseDate`). The page sends `contact` as free text — it is
   resolved to a CrmContact by name/email (contactId), and the page-facing
   `company` comes from that linked contact. Moving a deal into
   'Closed Won'/'Closed Lost' stamps `closedAt` (powers dashboard stats).
   ─────────────────────────────────────────────────────────────── */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const WRITE_ROLES = ['super_admin', 'tenant_admin', 'ceo', 'admin', 'company_hr_admin', 'hr_admin', 'hrhead', 'recruitmenthead', 'recruiter', 'recruiter_admin'];

const CLOSED_STAGES = ['Closed Won', 'Closed Lost'];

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

/** 'YYYY-MM-DD' → Date at UTC midnight (null when unparseable). */
function toDBDate(dateStr: unknown): Date | null {
  const s = String(dateStr || '').slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
}

/** Resolve the caller's Employee record (owner stamping + company fallback). */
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

/** Resolve free-text contact (name or email) to a CrmContact id. */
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

type DealRow = Prisma.CrmDealGetPayload<{
  include: {
    contact: { select: { firstName: true; lastName: true; company: true } };
    owner: { select: { firstName: true; lastName: true } };
  };
}>;

function mapDeal(d: DealRow) {
  return {
    id: d.id,
    name: d.name,
    contact: d.contact ? `${d.contact.firstName} ${d.contact.lastName || ''}`.trim() : '',
    company: d.contact?.company || '',
    value: d.amount,
    stage: d.stage,
    probability: d.probability,
    closeDate: d.expectedCloseDate ? new Date(d.expectedCloseDate).toISOString().slice(0, 10) : 'TBD',
    owner: d.owner ? `${d.owner.firstName} ${d.owner.lastName || ''}`.trim() : '',
    description: d.description || '',
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString().slice(0, 10) : '',
  };
}

const DEAL_INCLUDE = {
  contact: { select: { firstName: true, lastName: true, company: true } },
  owner: { select: { firstName: true, lastName: true } },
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
    const stage = searchParams.get('stage') || 'All';
    const owner = searchParams.get('owner') || 'All';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const where: Prisma.CrmDealWhereInput = { isActive: true };
    if (companyId) where.companyId = companyId;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { contact: { OR: [{ firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }] } },
        { contact: { company: { contains: search, mode: 'insensitive' } } },
      ];
    }
    if (stage !== 'All') where.stage = { equals: stage, mode: 'insensitive' };
    if (owner !== 'All') {
      // Legacy owner-name filter: resolve matching employees, then their deals.
      const ownerEmployees = await db.employee.findMany({
        where: ownerNameWhere(owner),
        select: { id: true },
      });
      if (!ownerEmployees.length) {
        const emptyStats = { totalPipeline: 0, weightedPipeline: 0, avgDealSize: 0, winRate: 0, wonCount: 0, lostCount: 0, activeCount: 0 };
        return json({ deals: [], total: 0, page, limit, totalPages: 0, stats: emptyStats });
      }
      where.ownerId = { in: ownerEmployees.map((e) => e.id) };
    }

    const [rows, total, statRows] = await Promise.all([
      db.crmDeal.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: DEAL_INCLUDE,
      }),
      db.crmDeal.count({ where }),
      db.crmDeal.findMany({ where, select: { amount: true, probability: true, stage: true } }),
    ]);

    const deals = rows.map(mapDeal);

    const active = statRows.filter((d) => !CLOSED_STAGES.includes(d.stage));
    const won = statRows.filter((d) => d.stage === 'Closed Won');
    const lost = statRows.filter((d) => d.stage === 'Closed Lost');
    const totalPipeline = active.reduce((s, d) => s + (d.amount || 0), 0);
    const weightedPipeline = active.reduce((s, d) => s + ((d.amount || 0) * (d.probability || 0)) / 100, 0);
    const stats = {
      totalPipeline,
      weightedPipeline,
      avgDealSize: active.length ? totalPipeline / active.length : 0,
      winRate: won.length + lost.length > 0 ? (won.length / (won.length + lost.length)) * 100 : 0,
      wonCount: won.length,
      lostCount: lost.length,
      activeCount: active.length,
    };

    return json({
      deals,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      stats,
    });
  } catch (error) {
    console.error('CRM Deals GET error:', error);
    return json({ error: 'Failed to fetch deals' }, 500);
  }
}

function ownerNameWhere(owner: string): Prisma.EmployeeWhereInput {
  const parts = owner.trim().split(/\s+/);
  return parts.length > 1
    ? { AND: [{ firstName: { equals: parts[0], mode: 'insensitive' } }, { lastName: { equals: parts.slice(1).join(' '), mode: 'insensitive' } }] }
    : { OR: [{ firstName: { equals: owner, mode: 'insensitive' } }, { lastName: { equals: owner, mode: 'insensitive' } }] };
}

export async function POST(request: Request) {
  const db = await getDb(request);
  try {
    const user = await requireUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!WRITE_ROLES.includes(user.role)) {
      return json({ error: 'You do not have permission to create CRM deals' }, 403);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { name, contact, value, stage, probability, closeDate, description } = body as Record<string, unknown>;

    if (!name || value === undefined || value === null || value === '') {
      return json({ error: 'Deal name and value are required' }, 400);
    }
    const nValue = Number(value);
    if (!Number.isFinite(nValue) || nValue < 0) {
      return json({ error: 'Deal value must be a non-negative number' }, 400);
    }

    const nProb = Number(probability);
    const parsedProbability = Number.isFinite(nProb) ? Math.min(100, Math.max(0, Math.round(nProb))) : 0;
    const stageStr = stage ? String(stage) : 'Qualification';
    const expectedCloseDate = toDBDate(closeDate);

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
      const queryCompanyId = new URL(request.url).searchParams.get('companyId') || undefined;
      resolvedCompanyId = queryCompanyId || me?.companyId || undefined;
    }

    const contactId = await resolveContactId(db, contact);

    const deal = await db.crmDeal.create({
      data: {
        name: String(name).trim(),
        contactId,
        stage: stageStr,
        amount: Math.round(nValue),
        probability: parsedProbability,
        expectedCloseDate,
        closedAt: CLOSED_STAGES.includes(stageStr) ? new Date() : null,
        ownerId: me?.id || null,
        description: description ? String(description) : null,
        companyId: resolvedCompanyId,
      },
      include: DEAL_INCLUDE,
    });

    return json({ deal: mapDeal(deal), message: 'Deal created successfully' }, 201);
  } catch (error) {
    console.error('CRM Deals POST error:', error);
    return json({ error: 'Failed to create deal' }, 500);
  }
}
