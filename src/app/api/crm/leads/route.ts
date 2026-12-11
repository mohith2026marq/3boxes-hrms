import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { getCompanyFilter } from '@/lib/companyScope';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

/* ───────────────────────────────────────────────────────────────
   3Boxes HRMS — CRM Leads API (REAL persistence)

   GET  /api/crm/leads?search&status&source&temperature&page&limit
        → { leads, total, page, limit, totalPages, stats }
   POST /api/crm/leads  (admin/HR roles) → 201 { lead, message }

   Rows live in the CrmLead table on the caller's tenant database.
   Reads: any authenticated user (company-scoped). Writes: WRITE_ROLES.
   ─────────────────────────────────────────────────────────────── */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const WRITE_ROLES = ['super_admin', 'tenant_admin', 'ceo', 'admin', 'company_hr_admin', 'hr_admin', 'hrhead', 'recruitmenthead', 'recruiter', 'recruiter_admin'];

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

/** 'Hot' for >=70, 'Warm' for >=40, 'Cold' below (same thresholds as before). */
function temperatureForScore(score: number): string {
  return score >= 70 ? 'Hot' : score >= 40 ? 'Warm' : 'Cold';
}

/** Company scope from getCompanyFilter() spread onto a typed where-input. */
function scopedCompanyId(companyFilter: Record<string, unknown> | null): string | undefined {
  if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
    return companyFilter.companyId;
  }
  return undefined;
}

type LeadRow = Prisma.CrmLeadGetPayload<{ include: { assignedTo: { select: { firstName: true; lastName: true } } } }>;

/** Map a DB row to the exact page-facing lead shape the CRM pages render. */
function mapLead(l: LeadRow) {
  const assignee = l.assignedTo ? `${l.assignedTo.firstName} ${l.assignedTo.lastName || ''}`.trim() : '';
  return {
    id: l.id,
    firstName: l.firstName,
    lastName: l.lastName || '',
    email: l.email || '',
    phone: l.phone || '',
    company: l.company || '',
    source: l.source,
    status: l.status,
    score: l.score,
    temperature: l.temperature,
    assignedTo: assignee || 'Unassigned',
    estimatedValue: l.estimatedValue,
    notes: l.notes || '',
    createdAt: l.createdAt ? new Date(l.createdAt).toISOString().slice(0, 10) : '',
  };
}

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
    const status = searchParams.get('status') || 'All';
    const source = searchParams.get('source') || 'All';
    const temperature = searchParams.get('temperature') || 'All';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const where: Prisma.CrmLeadWhereInput = { isActive: true };
    if (companyId) where.companyId = companyId;
    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { company: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (status !== 'All') where.status = status;
    if (source !== 'All') where.source = { equals: source, mode: 'insensitive' };
    if (temperature !== 'All') where.temperature = temperature;

    const statsWhere: Prisma.CrmLeadWhereInput = { isActive: true };
    if (companyId) statsWhere.companyId = companyId;

    const [rows, total, statRows] = await Promise.all([
      db.crmLead.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { assignedTo: { select: { firstName: true, lastName: true } } },
      }),
      db.crmLead.count({ where }),
      db.crmLead.findMany({
        where: statsWhere,
        select: { status: true, score: true, temperature: true },
      }),
    ]);

    const leads = rows.map(mapLead);

    const statTotal = statRows.length;
    const byStatus = (s: string) => statRows.filter((r) => r.status === s).length;
    const stats = {
      total: statTotal,
      new: byStatus('New'),
      contacted: byStatus('Contacted'),
      qualified: byStatus('Qualified'),
      converted: byStatus('Converted'),
      unqualified: byStatus('Unqualified'),
      hot: statRows.filter((r) => r.temperature === 'Hot').length,
      avgScore: statTotal ? Math.round(statRows.reduce((s, r) => s + (r.score || 0), 0) / statTotal) : 0,
      conversionRate: statTotal ? ((byStatus('Converted') / statTotal) * 100).toFixed(1) : '0',
    };

    return json({
      leads,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      stats,
    });
  } catch (error) {
    console.error('CRM Leads GET error:', error);
    return json({ error: 'Failed to fetch leads' }, 500);
  }
}

export async function POST(request: Request) {
  const db = await getDb(request);
  try {
    const user = await requireUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!WRITE_ROLES.includes(user.role)) {
      return json({ error: 'You do not have permission to create CRM leads' }, 403);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { firstName, lastName, email, phone, company, title, source, status, score, estimatedValue, notes, assignedToId } = body as Record<string, unknown>;

    if (!firstName || !lastName || !email) {
      return json({ error: 'First name, last name, and email are required' }, 400);
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return json({ error: 'A valid email is required' }, 400);
    }

    const nScore = Number(score);
    const parsedScore = Number.isFinite(nScore) ? Math.min(100, Math.max(0, Math.round(nScore))) : 50;
    const nValue = Number(estimatedValue);
    const parsedValue = Number.isFinite(nValue) ? Math.max(0, Math.round(nValue)) : 0;

    // companyId: requester's own scope wins (non-admins/admin-with-switcher),
    // otherwise honour an explicit body/query companyId (pages may pass one).
    const companyFilter = await getCompanyFilter(request);
    let resolvedCompanyId: string | undefined;
    const scopedId = scopedCompanyId(companyFilter);
    if (scopedId) {
      resolvedCompanyId = scopedId;
    } else if (typeof body.companyId === 'string' && body.companyId) {
      resolvedCompanyId = body.companyId;
    } else {
      resolvedCompanyId = new URL(request.url).searchParams.get('companyId') || undefined;
    }

    const lead = await db.crmLead.create({
      data: {
        firstName: String(firstName).trim(),
        lastName: String(lastName || '').trim(),
        email: String(email).trim(),
        phone: phone ? String(phone) : null,
        company: company ? String(company) : null,
        title: title ? String(title) : null,
        source: source ? String(source) : 'Website',
        status: status ? String(status) : 'New',
        score: parsedScore,
        temperature: temperatureForScore(parsedScore),
        estimatedValue: parsedValue,
        assignedToId: typeof assignedToId === 'string' && assignedToId ? assignedToId : null,
        notes: notes ? String(notes) : null,
        companyId: resolvedCompanyId,
      },
      include: { assignedTo: { select: { firstName: true, lastName: true } } },
    });

    return json({ lead: mapLead(lead), message: 'Lead created successfully' }, 201);
  } catch (error) {
    console.error('CRM Leads POST error:', error);
    return json({ error: 'Failed to create lead' }, 500);
  }
}
