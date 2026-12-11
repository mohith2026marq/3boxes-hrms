import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { getCompanyFilter } from '@/lib/companyScope';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

/* ───────────────────────────────────────────────────────────────
   3Boxes HRMS — CRM Contacts API (REAL persistence)

   GET  /api/crm/contacts?search&type&status&source&page&limit
        → { contacts, total, page, limit, totalPages }
   POST /api/crm/contacts (admin/HR roles) → 201 { contact, message }

   Rows live in the CrmContact table. `title` maps to the `designation`
   column; per-contact dealCount / totalDealValue are aggregated from the
   linked CrmDeal rows. The legacy free-text `type` field (Lead/Customer/
   Partner/Vendor) has no dedicated column, so it is derived: a contact
   with a 'Closed Won' deal is a Customer, otherwise a Lead.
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

function scopedCompanyId(companyFilter: Record<string, unknown> | null): string | undefined {
  if (companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string') {
    return companyFilter.companyId;
  }
  return undefined;
}

/** Deal aggregates for a set of contact ids (count, value, has-won flag). */
async function dealAggregates(
  db: Awaited<ReturnType<typeof getDb>>,
  contactIds: string[]
): Promise<Map<string, { count: number; value: number; won: boolean }>> {
  const map = new Map<string, { count: number; value: number; won: boolean }>();
  if (!contactIds.length) return map;
  const deals = await db.crmDeal.findMany({
    where: { contactId: { in: contactIds }, isActive: true },
    select: { contactId: true, amount: true, stage: true },
  });
  for (const d of deals) {
    if (!d.contactId) continue;
    const agg = map.get(d.contactId) || { count: 0, value: 0, won: false };
    agg.count += 1;
    agg.value += d.amount || 0;
    if (d.stage === 'Closed Won') agg.won = true;
    map.set(d.contactId, agg);
  }
  return map;
}

type ContactRow = Prisma.CrmContactGetPayload<Record<string, never>>;

/** Map a DB row + deal aggregates to the page-facing contact shape. */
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
    const type = searchParams.get('type') || 'All';
    const status = searchParams.get('status') || 'All';
    const source = searchParams.get('source') || 'All';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const where: Prisma.CrmContactWhereInput = { isActive: true };
    if (companyId) where.companyId = companyId;
    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { company: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (status !== 'All') where.status = { equals: status, mode: 'insensitive' };
    if (source !== 'All') where.source = { equals: source, mode: 'insensitive' };
    // Legacy `type` filter (Lead/Customer/...): derived from won deals.
    if (type !== 'All') {
      where.deals = type === 'Customer' ? { some: { stage: 'Closed Won' } } : { none: { stage: 'Closed Won' } };
    }

    const [rows, total] = await Promise.all([
      db.crmContact.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.crmContact.count({ where }),
    ]);

    const aggs = await dealAggregates(db, rows.map((r) => r.id));
    const contacts = rows.map((c) => mapContact(c, aggs.get(c.id)));

    return json({
      contacts,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error('CRM Contacts GET error:', error);
    return json({ error: 'Failed to fetch contacts' }, 500);
  }
}

export async function POST(request: Request) {
  const db = await getDb(request);
  try {
    const user = await requireUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!WRITE_ROLES.includes(user.role)) {
      return json({ error: 'You do not have permission to create CRM contacts' }, 403);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { firstName, lastName, email, phone, company, title, type, status, source, address, notes } = body as Record<string, unknown>;

    if (!firstName || !lastName || !email) {
      return json({ error: 'First name, last name, and email are required' }, 400);
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return json({ error: 'A valid email is required' }, 400);
    }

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

    const contact = await db.crmContact.create({
      data: {
        firstName: String(firstName).trim(),
        lastName: String(lastName || '').trim(),
        email: String(email).trim(),
        phone: phone ? String(phone) : null,
        company: company ? String(company) : null,
        designation: title ? String(title) : null,
        // `type` (Lead/Customer/Partner/Vendor) has no column — derived on read.
        status: status ? String(status) : 'Active',
        source: source ? String(source) : 'website',
        address: address ? String(address) : null,
        notes: notes ? String(notes) : null,
        companyId: resolvedCompanyId,
      },
    });

    void type; // accepted for shape compatibility; derivation happens on GET

    return json({ contact: mapContact(contact, { count: 0, value: 0, won: false }), message: 'Contact created successfully' }, 201);
  } catch (error) {
    console.error('CRM Contacts POST error:', error);
    return json({ error: 'Failed to create contact' }, 500);
  }
}
