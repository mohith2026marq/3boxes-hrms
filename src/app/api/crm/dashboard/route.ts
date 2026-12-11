import { NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { getCompanyFilter } from '@/lib/companyScope';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

/* ───────────────────────────────────────────────────────────────
   3Boxes HRMS — CRM Dashboard API (REAL aggregation)

   GET /api/crm/dashboard → { stats, pipelineByStage, monthlyRevenue, leadSources }

   All numbers are computed from the Crm* tables in the caller's tenant
   database (company-scoped):
     stats.totalContacts    — count of active contacts
     stats.activeDeals     — deals not yet Closed Won / Closed Lost
     stats.pipelineValue   — Σ amount of active deals
     stats.wonThisMonth    — deals closed won this calendar month
     stats.lostThisMonth   — deals closed lost this calendar month
     stats.winRate         — won / (won + lost) overall
   ─────────────────────────────────────────────────────────────── */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const CLOSED_STAGES = ['Closed Won', 'Closed Lost'];

const STAGE_ORDER = ['Qualification', 'Needs Analysis', 'Value Proposition', 'Decision', 'Negotiation', 'Proposal', 'Closed Won', 'Closed Lost'];

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
    const companyId =
      companyFilter && 'companyId' in companyFilter && typeof companyFilter.companyId === 'string'
        ? companyFilter.companyId
        : undefined;

    const contactWhere: Prisma.CrmContactWhereInput = { isActive: true };
    if (companyId) contactWhere.companyId = companyId;
    const dealWhere: Prisma.CrmDealWhereInput = { isActive: true };
    if (companyId) dealWhere.companyId = companyId;
    const leadWhere: Prisma.CrmLeadWhereInput = { isActive: true };
    if (companyId) leadWhere.companyId = companyId;

    const [totalContacts, dealRows, leadRows] = await Promise.all([
      db.crmContact.count({ where: contactWhere }),
      db.crmDeal.findMany({
        where: dealWhere,
        select: { amount: true, stage: true, closedAt: true, updatedAt: true, createdAt: true },
      }),
      db.crmLead.findMany({ where: leadWhere, select: { source: true } }),
    ]);

    /* ── deals ── */
    const active = dealRows.filter((d) => !CLOSED_STAGES.includes(d.stage));
    const won = dealRows.filter((d) => d.stage === 'Closed Won');
    const lost = dealRows.filter((d) => d.stage === 'Closed Lost');
    const pipelineValue = active.reduce((s, d) => s + (d.amount || 0), 0);

    // Effective close time: closedAt, else the row's last touch (imports
    // that never stamped closedAt still count toward this month's wins).
    const effectiveClose = (d: { closedAt: Date | null; updatedAt: Date | null; createdAt: Date | null }): Date =>
      new Date((d.closedAt || d.updatedAt || d.createdAt) as Date);

    const now = new Date();
    const monthStart = new Date(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const wonThisMonth = won.filter((d) => effectiveClose(d) >= monthStart).length;
    const lostThisMonth = lost.filter((d) => effectiveClose(d) >= monthStart).length;
    const winRate = won.length + lost.length > 0 ? Math.round((won.length / (won.length + lost.length)) * 1000) / 10 : 0;

    /* ── pipeline by stage (canonical order first, extras after) ── */
    const stageMap = new Map<string, { value: number; count: number }>();
    for (const d of dealRows) {
      const agg = stageMap.get(d.stage) || { value: 0, count: 0 };
      agg.value += d.amount || 0;
      agg.count += 1;
      stageMap.set(d.stage, agg);
    }
    const presentStages = Array.from(stageMap.keys());
    const orderedStages = [
      ...STAGE_ORDER.filter((s) => presentStages.includes(s)),
      ...presentStages.filter((s) => !STAGE_ORDER.includes(s)).sort(),
    ];
    const pipelineByStage = orderedStages.map((stage) => ({ stage, ...(stageMap.get(stage) as { value: number; count: number }) }));

    /* ── monthly revenue: last 12 months of Closed Won amounts ── */
    const revenueByMonth = new Map<string, number>(); // 'YYYY-MM' → amount
    for (const d of won) {
      const at = effectiveClose(d);
      const key = `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
      revenueByMonth.set(key, (revenueByMonth.get(key) || 0) + (d.amount || 0));
    }
    const monthlyRevenue: { month: string; revenue: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(now.getUTCFullYear(), now.getUTCMonth() - i, 1);
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      monthlyRevenue.push({ month: MONTH_LABELS[dt.getUTCMonth()], revenue: revenueByMonth.get(key) || 0 });
    }

    /* ── lead sources ── */
    const sources = new Map<string, number>();
    for (const l of leadRows) {
      sources.set(l.source || 'Other', (sources.get(l.source || 'Other') || 0) + 1);
    }
    const leadSources = Array.from(sources.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, value]) => ({ name, value }));

    const stats = {
      totalContacts,
      activeDeals: active.length,
      pipelineValue,
      wonThisMonth,
      lostThisMonth,
      winRate,
    };

    return json({
      stats,
      pipelineByStage,
      monthlyRevenue,
      leadSources,
    });
  } catch (error) {
    console.error('CRM Dashboard API error:', error);
    return json({ error: 'Failed to fetch CRM dashboard data' }, 500);
  }
}
