/**
 * One-off diagnostic API route to check the actual Tenant, CompanyGroup, and
 * Company table schemas in production. Useful for debugging schema drift.
 *
 * GET /api/debug/schema[?table=MeetingMinutes&schema=tenant_marqaitechgroup]
 */
import { NextResponse } from 'next/server';
import { neon } from '@neondatabase/serverless';
import { Pool } from 'pg';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders() });
}

/** Provider-aware SQL client — same selection logic as scripts/schema-sync.js:
 * Neon hosts get the Neon serverless driver; Supabase / plain PostgreSQL get a
 * node-postgres pool. Both are normalized to ONE call shape used by this route:
 * `sql(queryString, params[])` → rows. (This route used neon() tagged
 * templates unconditionally, which "fetch failed" against the Supabase
 * platform DB after the 2026-12-14 migration.) */
function makeSqlClient(connectionString: string) {
  if (/\.neon\.tech(?::\d+|\/|$)/i.test(String(connectionString))) {
    const n = neon(connectionString);
    return async (query: string, params: unknown[] = []) => n(query, params);
  }
  const cleaned = String(connectionString)
    .replace(/([?&])sslmode=[^&]*/gi, '$1')
    .replace(/\?&+/i, '?')
    .replace(/[?&]$/i, '');
  const isLocal = /localhost|127\.0\.0\.1/.test(cleaned);
  const pool = new Pool({
    connectionString: cleaned,
    max: 1,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
  });
  return async (query: string, params: unknown[] = []) =>
    (await pool.query(query, params)).rows;
}

export async function GET(request: Request) {
  // Super-admin only
  const token = getTokenFromHeaders(request);
  if (!token) return NextResponse.json({ error: 'No token' }, { status: 401, headers: corsHeaders() });
  const decoded = await verifyToken(token);
  if (!decoded) return NextResponse.json({ error: 'Bad token' }, { status: 401, headers: corsHeaders() });
  if (decoded.role !== 'super_admin') {
    return NextResponse.json({ error: 'Super admin only' }, { status: 403, headers: corsHeaders() });
  }

  // DATABASE_URL (Supabase) wins when it is a PostgreSQL URL — see src/lib/db.ts.
  const dbUrl = process.env.DATABASE_URL;
  const connectionString = (dbUrl && dbUrl.startsWith('postgresql://'))
    ? dbUrl
    : (process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL);
  if (!connectionString || connectionString.startsWith('file:')) {
    return NextResponse.json({ error: 'No DB connection', connectionString: null }, { headers: corsHeaders() });
  }

  try {
    const sql = makeSqlClient(connectionString);
    const { searchParams } = new URL(request.url);

    /* Targeted inspection: ?table=<Name>&schema=<schema> returns that table's
     * columns, its owner, and the role the platform connection runs as — the
     * exact facts needed to diagnose tenant-schema drift (missing columns +
     * ownership). Unqualified ?table= queries every schema that has it. */
    const table = searchParams.get('table');
    const targetSchema = searchParams.get('schema');
    if (table) {
      const columns = await sql(`SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_name = $1 ORDER BY table_schema, ordinal_position`, [table]);
      const owners = await sql(`SELECT n.nspname AS schema_name, c.relname AS table_name, pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relname = $1 AND c.relkind = 'r'`, [table]);
      const me = await sql(`SELECT current_user, current_database()`, []);
      const filteredCols = targetSchema ? columns.filter((c: any) => c.table_schema === targetSchema) : columns;
      const filteredOwners = targetSchema ? owners.filter((o: any) => o.schema_name === targetSchema) : owners;
      return NextResponse.json({
        requestedTable: table,
        requestedSchema: targetSchema,
        connectionUser: me[0]?.current_user ?? null,
        database: me[0]?.current_database ?? null,
        columns: filteredCols,
        owners: filteredOwners,
      }, { headers: corsHeaders() });
    }

    const [tenantCols, companyCols, companyGroupCols, featureFlagExists, groupCounts, companyCounts] = await Promise.all([
      sql(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'Tenant' ORDER BY ordinal_position`),
      sql(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'Company' ORDER BY ordinal_position`),
      sql(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'CompanyGroup' ORDER BY ordinal_position`),
      sql(`SELECT table_name FROM information_schema.tables WHERE table_name = 'FeatureFlag'`),
      sql(`SELECT "tenantId", COUNT(*) as group_count FROM "CompanyGroup" GROUP BY "tenantId"`),
      sql(`SELECT COUNT(*) as total_companies FROM "Company"`),
    ]);

    return NextResponse.json({
      tenantColumns: tenantCols.map((c: any) => `${c.column_name}(${c.data_type})`),
      companyColumns: companyCols.map((c: any) => `${c.column_name}(${c.data_type})`),
      companyGroupColumns: companyGroupCols.map((c: any) => `${c.column_name}(${c.data_type})`),
      featureFlagTableExists: featureFlagExists.length > 0,
      groupsPerTenant: groupCounts,
      totalCompanies: companyCounts[0]?.total_companies ?? 0,
    }, { headers: corsHeaders() });
  } catch (err: unknown) {
    const msg = err && err.message ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500, headers: corsHeaders() });
  }
}
