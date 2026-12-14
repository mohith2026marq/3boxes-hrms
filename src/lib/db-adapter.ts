/**
 * 3Boxes HRMS — Shared database adapter selection (single source of truth)
 *
 * Picks the Prisma driver adapter for a connection string:
 *   - Neon hosts (.neon.tech, production)     → PrismaNeon (Neon serverless driver)
 *   - Everything else (Supabase pooler, plain
 *     PostgreSQL, localhost, dev environments) → PrismaPg (standard pg driver)
 *
 * Supabase PostgreSQL (aws-*.pooler.supabase.com) speaks the standard
 * PostgreSQL wire protocol over TCP — it is NOT Neon, so the Neon
 * serverless WebSocket driver cannot connect to it. The plain `pg`
 * driver works for Supabase in local development AND in production on
 * Vercel (Node runtime), so the only routing rule needed is: Neon host →
 * PrismaNeon, everything else → PrismaPg.
 *
 * Used by src/lib/db.ts (platform DB) and src/lib/tenant-db.ts (per-tenant
 * DBs). Import createDbAdapter from '@/lib/db-adapter' — do not duplicate
 * this logic elsewhere.
 */
import { PrismaNeon } from '@prisma/adapter-neon'
import { PrismaPg } from '@prisma/adapter-pg'
import { neonConfig } from '@neondatabase/serverless'
import wsModule from 'ws'

// Node-side Neon fix: the serverless driver needs an explicit WebSocket
// constructor outside edge runtimes. Native WebSocket can be unavailable or
// shimmed in some Node/Next runtimes — the `ws` package is always reliable.
neonConfig.webSocketConstructor = wsModule as unknown as typeof WebSocket

/** True when the connection string points at a Neon PostgreSQL host. */
export function isNeonConnectionString(connectionString: string): boolean {
  // Host appears as @user:pass@<host>/ — match `.neon.tech` followed by the
  // path separator, a port or end-of-string. Passwords are URL-encoded so a
  // literal `.neon.tech` inside credentials cannot false-positive here.
  return /\.neon\.tech(?::\d+|\/|$)/i.test(connectionString)
}

/**
 * Extract the `schema=...` parameter from a connection URL.
 *
 * On Supabase a whole PostgreSQL DATABASE maps to a SCHEMA in the single
 * `postgres` database (e.g. dedicated tenant DB "tenant_marqaitechgroup" →
 * schema of the same name). The connection URL therefore carries a
 * `?schema=<name>` parameter. It is NOT a libpq parameter — pg would
 * reject it — so it must be removed from the URL before handing it to the
 * driver, and instead passed to PrismaPg as `{ schema }`, because the
 * Prisma query compiler QUALIFIES every table reference with the schema
 * (default "public"): without this, queries compile to `FROM "public"."User"`
 * and hit "permission denied for table ..." on tenant schemas.
 */
export function extractSchemaParam(connectionString: string): { schema?: string; cleaned: string } {
  const m = /[?&]schema=([^&\s]+)/.exec(connectionString)
  if (!m) return { cleaned: connectionString }
  const cleaned = connectionString
    .replace(/([?&])schema=[^&]*/gi, '$1')
    .replace(/\?&+/i, '?')
    .replace(/[?&]$/i, '')
  return { schema: decodeURIComponent(m[1]), cleaned }
}

/**
 * Remove `sslmode=...` from a connection URL.
 * pg-connection-string maps `sslmode=require` to FULL verification
 * (rejectUnauthorized: true) which overrides any ssl object passed alongside
 * and fails against Supabase's private CA. The explicit ssl option passed by
 * the caller governs TLS instead (encryption on, chain check off — the
 * repo-wide convention for Supabase/Neon self-owned CAs).
 */
export function stripSslModeParam(connectionString: string): string {
  return connectionString
    .replace(/([?&])sslmode=[^&]*/gi, '$1')
    .replace(/\?&+/i, '?')
    .replace(/[?&]$/i, '')
}

/**
 * Build the Prisma driver adapter for a connection string.
 * Local dev / non-Neon hosts (Supabase) → PrismaPg; Neon production → PrismaNeon.
 */
export function createDbAdapter(connectionString: string) {
  const isLocal = /localhost|127\.0\.0\.1|\[::1\]/i.test(connectionString)
  if (process.env.NODE_ENV !== 'production' || isLocal || !isNeonConnectionString(connectionString)) {
    // Supabase's pooler (aws-*.pooler.supabase.com) presents certificates
    // signed by Supabase's own private CA ("Supabase Intermediate 2021 CA"),
    // which is not in the public/browser trust stores Node bundles — strict
    // verification fails with UNABLE_TO_VERIFY / self-signed chain errors.
    // TLS encryption stays ON; only chain validation is skipped (the same
    // convention the repo already uses for raw pg Pools in
    // tenant-db-provision.ts and the build-time sync scripts).
    const { schema, cleaned } = extractSchemaParam(connectionString)
    return new PrismaPg(
      {
        connectionString: stripSslModeParam(cleaned),
        ssl: isLocal ? false : { rejectUnauthorized: false },
      },
      schema ? { schema } : undefined,
    )
  }

  // Task 78: some tenant registry rows carry `channel_binding=require` (Neon
  // default in some console copies). The neon HTTP driver path used in the
  // Vercel runtime cannot complete the SCRAM channel-binding handshake for
  // those rows, so every tenant query 503s (DB_UNAVAILABLE) — while the same
  // string works from local scripts. Strip the parameter defensively; the
  // connection stays TLS-encrypted via sslmode=require.
  const sanitized = connectionString
    .replace(/([?&])channel_binding=[^&]*&?/, '$1')
    .replace(/\?&/, '?')
    .replace(/[?&]$/, '')
  return new PrismaNeon({ connectionString: sanitized })
}
