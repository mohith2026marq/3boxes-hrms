import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { getCompanyFilter } from '@/lib/companyScope';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

/* ───────────────────────────────────────────────────────────────
   3Boxes HRMS — CRM Deals [id] API (REAL persistence)

   PUT / PATCH /api/crm/deals/{id} → { deal, message }
   DELETE /api/crm/deals/{id}     → soft-delete (isActive: false)

   Writes require an admin/HR role; 404 when the deal does not exist
   (or lies outside the caller's company scope). Moving into a closed
   stage stamps closedAt (and clears it when re-opened).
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

/** 'YYYY-MM-DD' → Date at UTC midnight (null when unparseable). */
function toDBDate(dateStr: unknown): Date | null {
  const s = String(dateStr || '').slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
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
    updatedAt: d.updatedAt ? new Date(d.updatedAt).toISOString().slice(0, 10) : '',
  };
}

const DEAL_INCLUDE = {
  contact: { select: { firstName: true, lastName: true, company: true } },
  owner: { select: { firstName: true, lastName: true } },
} as const;

export async function OPTIONS() {
  return NextResponse.json({}, { headers: CORS });
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const db = await getDb(request);
  const { id } = await params;
  try {
    const user = await requireUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!WRITE_ROLES.includes(user.role)) {
      return json({ error: 'You do not have permission to update CRM deals' }, 403);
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

    const companyFilter = await getCompanyFilter(request);
    const where: Prisma.CrmDealWhereInput = { id };
    if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
      where.companyId = companyFilter.companyId;
    }
    const existing = await db.crmDeal.findFirst({ where, select: { id: true, closedAt: true } });
    if (!existing) return json({ error: 'Deal not found' }, 404);

    const contactId = await resolveContactId(db, contact);

    const deal = await db.crmDeal.update({
      where: { id },
      data: {
        name: String(name).trim(),
        contactId,
        stage: stageStr,
        amount: Math.round(nValue),
        probability: parsedProbability,
        expectedCloseDate: toDBDate(closeDate),
        // Stamp the close when entering a closed stage; clear when re-opened.
        closedAt: CLOSED_STAGES.includes(stageStr) ? existing.closedAt || new Date() : null,
        description: description ? String(description) : null,
      },
      include: DEAL_INCLUDE,
    });

    return json({ deal: mapDeal(deal), message: 'Deal updated successfully' });
  } catch (error) {
    console.error('CRM Deals PUT error:', error);
    return json({ error: 'Failed to update deal' }, 500);
  }
}

export const PATCH = PUT;

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const db = await getDb(request);
  const { id } = await params;
  try {
    const user = await requireUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!WRITE_ROLES.includes(user.role)) {
      return json({ error: 'You do not have permission to delete CRM deals' }, 403);
    }

    const companyFilter = await getCompanyFilter(request);
    const where: Prisma.CrmDealWhereInput = { id };
    if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
      where.companyId = companyFilter.companyId;
    }
    const existing = await db.crmDeal.findFirst({ where, select: { id: true } });
    if (!existing) return json({ error: 'Deal not found' }, 404);

    // Soft delete keeps history; GET filters isActive=true.
    await db.crmDeal.update({ where: { id }, data: { isActive: false } });

    return json({ message: `Deal ${id} deleted successfully` });
  } catch (error) {
    console.error('CRM Deals DELETE error:', error);
    return json({ error: 'Failed to delete deal' }, 500);
  }
}
