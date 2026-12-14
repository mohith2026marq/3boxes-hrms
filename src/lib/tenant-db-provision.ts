/**
 * 3Boxes HRMS — Automatic Tenant Database Provisioning
 *
 * Called by /api/trial/register and /api/trial/approve to automatically
 * create an isolated PostgreSQL namespace for each new tenant on the SAME
 * PostgreSQL project as the platform DB. No manual console steps required.
 *
 * Two provider paths, auto-selected from the platform DB connection string:
 *
 *   Supabase (current production — *.pooler.supabase.com):
 *     Supabase exposes a single `postgres` database, so per-tenant
 *     isolation is one SCHEMA per tenant plus one LOGIN ROLE per tenant.
 *     1. Connect to the platform DB as the admin (postgres) user
 *     2. CREATE SCHEMA tenant_<slug> + CREATE ROLE app_<slug>
 *        (role search_path points at the tenant schema)
 *     3. Push the schema DDL from prisma/tenant-schema.sql AS the tenant
 *        role (its search_path GUC routes unqualified DDL into the schema)
 *     4. Return the role's pooler connection string for the registry
 *
 *   Neon (legacy — *.neon.tech):
 *     1. Connect to platform DB maintenance endpoint (postgres DB)
 *     2. CREATE DATABASE tenant_<slug>  ← new DB in same Neon project
 *     3. Connect to the new database
 *     4. Run schema DDL on the new DB
 *
 *   5. Caller then inserts the tenant's rows + registers the DB via
 *      registerTenantDatabase()
 *
 * No external services are called. No cloud API keys required.
 * The platform DB user already has the needed privileges
 * (Supabase `postgres` has CREATEROLE; Neon `neondb_owner` has CREATEDB).
 *
 * The schema DDL is generated once via:
 *   bunx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script > prisma/tenant-schema.sql
 *
 * Re-run that command whenever prisma/schema.prisma changes.
 */

import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// ─── Types ────────────────────────────────────────────────────────────

export interface ProvisionResult {
  databaseName: string;
  connectionString: string;
  directConnectionString: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────

/** Platform DB connection string. DATABASE_URL (Supabase) wins when it is a
 * PostgreSQL URL; the legacy Neon integration vars stay as fallbacks
 * (see src/lib/db.ts for the full rationale). */
function getPlatformUrl(): string {
  const dbUrl = process.env.DATABASE_URL
  if (dbUrl && dbUrl.startsWith('postgresql://')) return dbUrl
  const platformUrl = process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL ||
    ''
  if (!platformUrl || !platformUrl.startsWith('postgresql://')) {
    throw new Error('No valid PostgreSQL connection string found in env (POSTGRES_PRISMA_URL / POSTGRES_URL / DATABASE_URL)');
  }
  return platformUrl;
}

/** True when the connection string points at a Supabase host. */
function isSupabaseUrl(connectionString: string): boolean {
  return /supabase\.(co|com)/i.test(String(connectionString)) || /\.pooler\.supabase\./i.test(String(connectionString));
}

/**
 * Remove `sslmode=...` from a connection URL — pg-connection-string maps
 * sslmode=require to full chain verification which fails against Supabase's
 * private CA; the explicit ssl option on the Pool governs TLS instead.
 */
function stripSslModeParam(connectionString: string): string {
  return connectionString
    .replace(/([?&])sslmode=[^&]*/gi, '$1')
    .replace(/\?&+/i, '?')
    .replace(/[?&]$/i, '');
}

/**
 * Sanitize a slug into a valid Postgres namespace name (schema or database).
 * Prefixed with `tenant_` so the first char is a letter and to avoid
 * collisions with system namespaces. Enforces a 40-char limit on the slug
 * portion so the full name stays well under Postgres's 63-char limit.
 */
function sanitizeDbName(slug: string): string {
  const cleaned = slug
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
  return `tenant_${cleaned || 'unnamed'}`;
}

/**
 * Sanitize a slug into a valid Postgres ROLE name for the Supabase path.
 * Role names avoid hyphens (hyphenated identifiers need quoting everywhere);
 * the mapping slug→role stays deterministic so re-runs resolve the same role.
 */
function sanitizeRoleName(slug: string): string {
  const cleaned = slug
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
  return `app_${cleaned || 'unnamed'}`;
}

/**
 * Build the Supabase connection strings for a tenant's dedicated role.
 *
 * Supabase gives a single `postgres` database; per-tenant isolation is one
 * SCHEMA per tenant plus one LOGIN ROLE per tenant whose search_path points
 * at that schema (supavisor strips `options=-csearch_path=...`, so the
 * role-level GUC is the reliable way to route unqualified SQL).
 */
function buildSupabaseTenantConnectionString(
  schemaName: string,
  roleName: string,
  rolePassword: string,
): { pooled: string; direct: string; rolePassword: string } {
  const platformUrl = getPlatformUrl();
  const url = new URL(platformUrl);

  // Project ref comes from the platform URL username (postgres.<ref>) or from
  // the dedicated role's username pattern <role>.<ref>.
  const platformUser = decodeURIComponent(url.username);
  const refMatch = platformUser.match(/^(postgres|[a-z0-9_]+)\.([a-z0-9]+)$/i);
  const projectRef = refMatch ? refMatch[2] : '';

  // Pooler host + ports from the platform URL (transaction 6543 / session 5432).
  const pooledUrl = new URL(platformUrl);
  pooledUrl.username = encodeURIComponent(`${roleName}${projectRef ? '.' + projectRef : ''}`);
  pooledUrl.password = encodeURIComponent(rolePassword);
  if (!/:(6543|5432)\//.test(pooledUrl.href)) {
    // default to the transaction pooler port when the URL carries none
    pooledUrl.port = pooledUrl.port || '6543';
  }

  const directUrl = new URL(pooledUrl);
  directUrl.port = '5432'; // session pooler — dedicated backend, full SQL surface

  // The Prisma query compiler QUALIFIES table references with a schema
  // (default "public"), so the registry connection string must carry the
  // tenant schema via `?schema=` — db-adapter.ts extracts it and passes it
  // to PrismaPg as `{ schema }` (see extractSchemaParam). The role-level
  // search_path GUC alone is NOT enough for Prisma's qualified SQL.
  pooledUrl.searchParams.set('schema', schemaName);
  directUrl.searchParams.set('schema', schemaName);

  return { pooled: pooledUrl.toString(), direct: directUrl.toString(), rolePassword };
}

/**
 * Load the schema DDL from `prisma/tenant-schema.sql`.
 *
 * To regenerate:
 *   bunx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script > prisma/tenant-schema.sql
 */
function loadSchemaSql(): string {
  const possiblePaths = [
    path.join(process.cwd(), 'prisma', 'tenant-schema.sql'),
    path.join(__dirname, '..', '..', 'prisma', 'tenant-schema.sql'),
  ];

  for (const p of possiblePaths) {
    try {
      if (fs.existsSync(p)) {
        return fs.readFileSync(p, 'utf8');
      }
    } catch {
      // try next path
    }
  }

  throw new Error(
    'prisma/tenant-schema.sql not found. Run: bunx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script > prisma/tenant-schema.sql'
  );
}

/**
 * Split a SQL script into individual statements, respecting string
 * literals and dollar-quoted blocks (Postgres function bodies).
 *
 * Naive but sufficient for Prisma-generated DDL — comments and complex
 * PL/pgSQL blocks are not common in `prisma migrate diff --script` output.
 */
function splitSqlStatements(sql: string): string[] {
  // Strip line comments (-- ...) and block comments (/* ... */)
  const cleaned = sql
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let dollarTag: string | null = null;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];

    // Dollar-quote detection ($tag$ ... $tag$)
    if (!inSingleQuote && !inDoubleQuote && ch === '$') {
      const match = cleaned.slice(i).match(/^\$[A-Za-z_]*\$/);
      if (match) {
        const tag = match[0];
        if (dollarTag === null) {
          dollarTag = tag;
          current += tag;
          i += tag.length - 1;
          continue;
        } else if (dollarTag === tag) {
          dollarTag = null;
          current += tag;
          i += tag.length - 1;
          continue;
        }
      }
    }

    if (dollarTag === null) {
      if (ch === "'" && !inDoubleQuote) {
        inSingleQuote = !inSingleQuote;
      } else if (ch === '"' && !inSingleQuote) {
        inDoubleQuote = !inDoubleQuote;
      } else if (ch === ';' && !inSingleQuote && !inDoubleQuote) {
        const stmt = current.trim();
        if (stmt) statements.push(stmt);
        current = '';
        continue;
      }
    }

    current += ch;
  }

  const last = current.trim();
  if (last) statements.push(last);
  return statements;
}

/** Execute DDL statements one by one; already-exists errors are idempotent wins. */
async function pushSchemaDdl(pool: Pool, label: string): Promise<void> {
  const schemaSql = loadSchemaSql();
  const statements = splitSqlStatements(schemaSql);
  console.log(`[TenantDBProvision] Executing ${statements.length} DDL statements on ${label}...`);

  let executed = 0;
  let failed = 0;
  const failures: string[] = [];
  for (const stmt of statements) {
    try {
      await pool.query(stmt);
      executed++;
    } catch (err: any) {
      const code = err?.code;
      const msg = err?.message || '';
      if (code === '42P07' || code === '42710' || /already exists/i.test(msg) || /duplicate key/i.test(msg)) {
        executed++;
      } else {
        failed++;
        if (failures.length < 5) {
          failures.push(`${code}: ${msg.slice(0, 200)}`);
        }
      }
    }
  }
  console.log(`[TenantDBProvision] Schema push complete: ${executed} succeeded, ${failed} failed (non-fatal)`);
  if (failures.length > 0) {
    console.log(`[TenantDBProvision] First few failures:`);
    failures.forEach(f => console.log(`  - ${f}`));
  }
}

// ─── Supabase path: schema + role per tenant ─────────────────────────

/**
 * Provision a tenant namespace (schema + login role) on the Supabase
 * platform project, then push the schema DDL as the tenant role.
 */
async function provisionSupabaseNamespace(
  slug: string,
  databaseName: string,
): Promise<ProvisionResult> {
  const roleName = sanitizeRoleName(slug);
  const rolePassword = crypto.randomBytes(24).toString('base64url');

  console.log(`[TenantDBProvision] Provisioning Supabase schema "${databaseName}" + role "${roleName}" for tenant slug "${slug}"`);

  // Admin connection to the platform DB (postgres user) — manage namespace + role.
  const adminPool = new Pool({
    connectionString: stripSslModeParam(getPlatformUrl()),
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
    max: 1,
  });

  try {
    // 1) schema
    await adminPool.query(`CREATE SCHEMA IF NOT EXISTS "${databaseName}"`);

    // 2) role (create or rotate password on re-runs)
    const existing = await adminPool.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [roleName]);
    if (existing.rows.length > 0) {
      await adminPool.query(`ALTER ROLE "${roleName}" WITH LOGIN PASSWORD $1`, [rolePassword]);
    } else {
      await adminPool.query(`CREATE ROLE "${roleName}" LOGIN PASSWORD $1`, [rolePassword]);
    }

    // 3) role GUC + grants. The role-level search_path routes unqualified SQL
    //    (raw pg pools) into the tenant schema.
    await adminPool.query(`ALTER ROLE "${roleName}" SET search_path = "${databaseName}"`);
    await adminPool.query(`GRANT USAGE ON SCHEMA "${databaseName}" TO "${roleName}"`);
    await adminPool.query(`GRANT CREATE ON SCHEMA "${databaseName}" TO "${roleName}"`);
    // Objects created by the role in its own schema are already owned by it;
    // default privileges keep future objects (e.g. created by admin) usable.
    await adminPool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${databaseName}" GRANT ALL PRIVILEGES ON TABLES TO "${roleName}"`);
    await adminPool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${databaseName}" GRANT ALL PRIVILEGES ON SEQUENCES TO "${roleName}"`);
  } finally {
    await adminPool.end();
  }

  // 4) push the schema DDL, connecting AS the tenant role (search_path GUC
  //    routes the unqualified CREATE TABLE statements into the tenant schema).
  const { pooled, direct } = buildSupabaseTenantConnectionString(databaseName, roleName, rolePassword);
  const tenantPool = new Pool({
    connectionString: stripSslModeParam(pooled),
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
    max: 1,
  });
  try {
    await pushSchemaDdl(tenantPool, `schema "${databaseName}" as role "${roleName}"`);
  } finally {
    await tenantPool.end();
  }

  console.log(`[TenantDBProvision] Supabase namespace "${databaseName}" ready for slug "${slug}"`);

  return {
    databaseName,
    connectionString: pooled,
    directConnectionString: direct,
  };
}

/** Drop a tenant's Supabase namespace (schema + role). */
async function dropSupabaseNamespace(slug: string, databaseName: string): Promise<void> {
  const roleName = sanitizeRoleName(slug);
  const adminPool = new Pool({
    connectionString: stripSslModeParam(getPlatformUrl()),
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
    max: 1,
  });
  try {
    await adminPool.query(`DROP SCHEMA IF EXISTS "${databaseName}" CASCADE`);
    // Drop role only after its owned objects are gone with the schema.
    await adminPool.query(`DROP ROLE IF EXISTS "${roleName}"`).catch(() => {
      // Role may still own objects elsewhere; non-fatal.
    });
    console.log(`[TenantDBProvision] Dropped Supabase schema "${databaseName}" + role "${roleName}"`);
  } finally {
    await adminPool.end();
  }
}

// ─── Neon path: CREATE DATABASE per tenant ────────────────────────────

/**
 * Build a connection string for a new database, reusing the same host/user
 * as the platform DB connection string. Just swaps the database name.
 */
function buildTenantConnectionString(databaseName: string): {
  pooled: string;
  direct: string;
} {
  const platformUrl = getPlatformUrl();

  // Strip channel_binding which causes issues with raw pg driver
  const cleaned = platformUrl
    .replace(/&channel_binding=[^&]*/, '')
    .replace(/\?&/, '?')
    .replace(/[?&]$/, '');

  const url = new URL(cleaned);
  url.pathname = `/${databaseName}`;

  // Pooled connection (default)
  const pooled = url.toString();

  // Direct connection — replace -pooler. with . for migrations
  let directUrl = pooled;
  if (url.hostname.includes('-pooler.')) {
    const directUrlObj = new URL(pooled);
    directUrlObj.hostname = url.hostname.replace('-pooler.', '.');
    directUrl = directUrlObj.toString();
  }

  return { pooled, direct: directUrl };
}

// ─── Main: provisionTenantDatabase ────────────────────────────────────

/**
 * Create a new isolated namespace for a tenant — Supabase schema+role when
 * the platform DB is on Supabase, a full database when it is on Neon.
 *
 * Idempotent: existing schemas/databases skip creation; the DDL push uses
 * IF NOT EXISTS-style idempotency.
 *
 * @param params.slug - tenant slug (e.g., "acme-corp")
 * @returns connection strings + database name
 */
export async function provisionTenantDatabase(
  params: { slug: string }
): Promise<ProvisionResult> {
  const { slug } = params;
  if (!slug) throw new Error('provisionTenantDatabase: slug is required');

  const databaseName = sanitizeDbName(slug);
  const platformUrl = getPlatformUrl();

  // Supabase: one schema + role per tenant inside the single postgres DB.
  if (isSupabaseUrl(platformUrl)) {
    return provisionSupabaseNamespace(slug, databaseName);
  }

  // Neon (legacy): separate physical database per tenant.
  const { pooled: connectionString, direct: directConnectionString } =
    buildTenantConnectionString(databaseName);

  console.log(`[TenantDBProvision] Provisioning database "${databaseName}" for tenant slug "${slug}"`);

  // NOTE: process.env.DATABASE_URL may be overridden to a SQLite path by
  // prisma.config.ts or other config — getPlatformUrl() already resolved the
  // right PostgreSQL string.

  // pg's `createdb` requires connecting to the SERVER, not a specific
  // database. Connect to the `postgres` maintenance DB to run CREATE DATABASE.
  const cleanedPlatformUrl = platformUrl
    .replace(/&channel_binding=[^&]*/, '')
    .replace(/\?&/, '?')
    .replace(/[?&]$/, '');
  const maintenanceUrlObj = new URL(cleanedPlatformUrl);
  maintenanceUrlObj.pathname = '/postgres';
  const maintenanceUrl = maintenanceUrlObj.toString();

  const isLocal = maintenanceUrl.includes('localhost') || maintenanceUrl.includes('127.0.0.1');
  const adminPool = new Pool({
    connectionString: maintenanceUrl,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
    max: 1,
  });

  try {
    // CREATE DATABASE (idempotent)
    const existing = await adminPool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [databaseName],
    );

    if (existing.rows.length > 0) {
      console.log(`[TenantDBProvision] Database "${databaseName}" already exists — skipping CREATE`);
    } else {
      // CREATE DATABASE cannot run inside a transaction block, and
      // cannot use parameter placeholders. Sanitize the name defensively.
      if (!/^tenant_[a-z0-9_]+$/.test(databaseName)) {
        throw new Error(`Invalid database name: ${databaseName}`);
      }
      console.log(`[TenantDBProvision] Creating database "${databaseName}"...`);
      await adminPool.query(`CREATE DATABASE "${databaseName}"`);
      console.log(`[TenantDBProvision] Database "${databaseName}" created.`);
    }
  } catch (error: any) {
    if (error?.code === '42P04' || /already exists/i.test(error?.message || '')) {
      console.log(`[TenantDBProvision] Database "${databaseName}" already exists (caught in error) — continuing`);
    } else {
      console.error(`[TenantDBProvision] Failed to create database "${databaseName}":`, error?.message || error);
      throw error;
    }
  } finally {
    await adminPool.end();
  }

  // Connect to new DB + push schema
  console.log(`[TenantDBProvision] Pushing schema to "${databaseName}"...`);

  const tenantPool = new Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
    max: 1,
  });

  try {
    await pushSchemaDdl(tenantPool, `"${databaseName}"`);
  } finally {
    await tenantPool.end();
  }

  console.log(`[TenantDBProvision] ✅ Provisioned "${databaseName}" for slug "${slug}"`);

  return {
    databaseName,
    connectionString,
    directConnectionString,
  };
}

/**
 * Drop a tenant namespace (used for cleanup if provisioning fails halfway,
 * or when a tenant is permanently deleted).
 *
 * WARNING: This permanently deletes all tenant data. Use with caution.
 */
export async function dropTenantDatabase(params: { slug: string }): Promise<void> {
  const { slug } = params;
  if (!slug) throw new Error('dropTenantDatabase: slug is required');

  const databaseName = sanitizeDbName(slug);
  const platformUrl = getPlatformUrl();

  // Supabase: drop the schema + role.
  if (isSupabaseUrl(platformUrl)) {
    return dropSupabaseNamespace(slug, databaseName);
  }

  // Neon (legacy): drop the whole database.
  const cleanedPlatformUrl = platformUrl
    .replace(/&channel_binding=[^&]*/, '')
    .replace(/\?&/, '?')
    .replace(/[?&]$/, '');
  const maintenanceUrlObj = new URL(cleanedPlatformUrl);
  maintenanceUrlObj.pathname = '/postgres';
  const maintenanceUrl = maintenanceUrlObj.toString();

  const isLocal = maintenanceUrl.includes('localhost') || maintenanceUrl.includes('127.0.0.1');
  const adminPool = new Pool({
    connectionString: maintenanceUrl,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
    max: 1,
  });

  try {
    // Terminate any active connections to the DB before dropping
    try {
      await adminPool.query(`
        SELECT pg_terminate_backend(pid)
        FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid()
      `, [databaseName]);
    } catch {
      // Non-fatal — terminate may fail if no connections exist
    }

    if (!/^tenant_[a-z0-9_]+$/.test(databaseName)) {
      throw new Error(`Invalid database name: ${databaseName}`);
    }
    await adminPool.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
    console.log(`[TenantDBProvision] Dropped database "${databaseName}"`);
  } finally {
    await adminPool.end();
  }
}
