import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { getCompanyFilter } from '@/lib/companyScope';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

/* ───────────────────────────────────────────────────────────────
   3Boxes HRMS — CRM Leads [id] API (REAL persistence)

   PUT / PATCH /api/crm/leads/{id} → { lead, message }
   DELETE /api/crm/leads/{id}     → soft-delete (isActive: false)

   Writes require an admin/HR role; 404 when the lead does not exist
   (or lies outside the caller's company scope).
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

function temperatureForScore(score: number): string {
  return score >= 70 ? 'Hot' : score >= 40 ? 'Warm' : 'Cold';
}

type LeadRow = Prisma.CrmLeadGetPayload<{ include: { assignedTo: { select: { firstName: true; lastName: true } } } }>;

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
    updatedAt: l.updatedAt ? new Date(l.updatedAt).toISOString().slice(0, 10) : '',
  };
}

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
      return json({ error: 'You do not have permission to update CRM leads' }, 403);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { firstName, lastName, email, phone, company, title, source, status, score, estimatedValue, notes, assignedToId } = body as Record<string, unknown>;

    if (!firstName || !lastName || !email) {
      return json({ error: 'First name, last name, and email are required' }, 400);
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return json({ error: 'A valid email is required' }, 400);
    }

    const nScore = Number(score);
    const parsedScore = Number.isFinite(nScore) ? Math.min(100, Math.max(0, Math.round(nScore))) : 50;
    const nValue = Number(estimatedValue);
    const parsedValue = Number.isFinite(nValue) ? Math.max(0, Math.round(nValue)) : 0;

    const companyFilter = await getCompanyFilter(request);
    const where: Prisma.CrmLeadWhereInput = { id };
    if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
      where.companyId = companyFilter.companyId;
    }
    const existing = await db.crmLead.findFirst({ where, select: { id: true } });
    if (!existing) return json({ error: 'Lead not found' }, 404);

    const lead = await db.crmLead.update({
      where: { id },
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
      },
      include: { assignedTo: { select: { firstName: true, lastName: true } } },
    });

    return json({ lead: mapLead(lead), message: 'Lead updated successfully' });
  } catch (error) {
    console.error('CRM Leads PUT error:', error);
    return json({ error: 'Failed to update lead' }, 500);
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
      return json({ error: 'You do not have permission to delete CRM leads' }, 403);
    }

    const companyFilter = await getCompanyFilter(request);
    const where: Prisma.CrmLeadWhereInput = { id };
    if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
      where.companyId = companyFilter.companyId;
    }
    const existing = await db.crmLead.findFirst({ where, select: { id: true } });
    if (!existing) return json({ error: 'Lead not found' }, 404);

    // Soft delete keeps history; GET filters isActive=true.
    await db.crmLead.update({ where: { id }, data: { isActive: false } });

    return json({ message: `Lead ${id} deleted successfully` });
  } catch (error) {
    console.error('CRM Leads DELETE error:', error);
    return json({ error: 'Failed to delete lead' }, 500);
  }
}
