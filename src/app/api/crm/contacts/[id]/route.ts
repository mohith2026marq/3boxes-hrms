import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { getCompanyFilter } from '@/lib/companyScope';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

/* ───────────────────────────────────────────────────────────────
   3Boxes HRMS — CRM Contacts [id] API (REAL persistence)

   PUT / PATCH /api/crm/contacts/{id} → { contact, message }
   DELETE /api/crm/contacts/{id}     → soft-delete (isActive: false)

   Writes require an admin/HR role; 404 when the contact does not exist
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

type ContactRow = Prisma.CrmContactGetPayload<Record<string, never>>;

function mapContact(c: ContactRow, agg?: { count: number; value: number; won: boolean }) {
  return {
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName || '',
    email: c.email || '',
    phone: c.phone || '',
    company: c.company || '',
    title: c.designation || '',
    type: agg?.won ? 'Customer' : 'Lead',
    status: c.status,
    source: c.source || '',
    lastContact: c.lastActivityAt
      ? new Date(c.lastActivityAt).toISOString().slice(0, 10)
      : c.createdAt
        ? new Date(c.createdAt).toISOString().slice(0, 10)
        : '',
    dealCount: agg?.count || 0,
    totalDealValue: agg?.value || 0,
    updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString().slice(0, 10) : '',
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
      return json({ error: 'You do not have permission to update CRM contacts' }, 403);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { firstName, lastName, email, phone, company, title, type, status, source } = body as Record<string, unknown>;

    if (!firstName || !lastName || !email) {
      return json({ error: 'First name, last name, and email are required' }, 400);
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return json({ error: 'A valid email is required' }, 400);
    }

    const companyFilter = await getCompanyFilter(request);
    const where: Prisma.CrmContactWhereInput = { id };
    if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
      where.companyId = companyFilter.companyId;
    }
    const existing = await db.crmContact.findFirst({ where, select: { id: true } });
    if (!existing) return json({ error: 'Contact not found' }, 404);

    const contact = await db.crmContact.update({
      where: { id },
      data: {
        firstName: String(firstName).trim(),
        lastName: String(lastName || '').trim(),
        email: String(email).trim(),
        phone: phone ? String(phone) : null,
        company: company ? String(company) : null,
        designation: title ? String(title) : null,
        status: status ? String(status) : 'Active',
        source: source ? String(source) : 'website',
      },
    });

    // Deal aggregates for the mapped response (count/value/won).
    const deals = await db.crmDeal.findMany({
      where: { contactId: id, isActive: true },
      select: { amount: true, stage: true },
    });
    const agg = {
      count: deals.length,
      value: deals.reduce((s, d) => s + (d.amount || 0), 0),
      won: deals.some((d) => d.stage === 'Closed Won'),
    };

    void type; // legacy free-text type: no column, derived on read

    return json({ contact: mapContact(contact, agg), message: 'Contact updated successfully' });
  } catch (error) {
    console.error('CRM Contacts PUT error:', error);
    return json({ error: 'Failed to update contact' }, 500);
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
      return json({ error: 'You do not have permission to delete CRM contacts' }, 403);
    }

    const companyFilter = await getCompanyFilter(request);
    const where: Prisma.CrmContactWhereInput = { id };
    if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
      where.companyId = companyFilter.companyId;
    }
    const existing = await db.crmContact.findFirst({ where, select: { id: true } });
    if (!existing) return json({ error: 'Contact not found' }, 404);

    // Soft delete keeps history; GET filters isActive=true.
    await db.crmContact.update({ where: { id }, data: { isActive: false } });

    return json({ message: `Contact ${id} deleted successfully` });
  } catch (error) {
    console.error('CRM Contacts DELETE error:', error);
    return json({ error: 'Failed to delete contact' }, 500);
  }
}
