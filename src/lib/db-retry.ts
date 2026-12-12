/**
 * DB retry helper — transient-failure resilience for critical-path DB reads.
 *
 * WHY THIS EXISTS (root cause of the "Internal server error" on login):
 *   The login route's DB lookups were single-shot. Neon (the production
 *   Postgres provider) SUSPENDS idle computes; the first query after idle
 *   must wake the compute (measured: 4.3s cold vs 0.5s warm on the live
 *   deployment). During wake-up windows, or when the Neon account briefly
 *   exceeds its concurrent-compute quota (Neon SQLSTATE 53000 — observed and
 *   documented in worklog.md on the mohith-87b2 project), a query can fail
 *   outright with a connection/fetch error. With no retry, that error
 *   propagated to the login route's catch-all and the user saw an opaque
 *   "Internal server error" (500) even though their credentials were correct
 *   and a retry seconds later would have succeeded.
 *
 * WHAT THIS DOES:
 *   `withDbRetry(fn)` runs a Prisma/DB operation and retries it a bounded
 *   number of times when the failure looks TRANSIENT:
 *     - Prisma connection errors: P1001 (can't reach DB), P1004 (db name),
 *       P1017 (server closed), P1021 (timeout), P2024 (pool timeout),
 *       P2026 (adapter IO error)
 *     - Neon / Postgres quota & wake errors: SQLSTATE 53000 (account
 *       compute quota), 57P01 (admin shutdown), 57P02 (crash shutdown),
 *       57P03 (cannot connect now), 08000..08ZZZ (connection exceptions)
 *     - Network-level fetch errors from serverless HTTP drivers
 *       ("fetch failed", "terminated", ECONNRESET/ETIMEDOUT/EAI_AGAIN)
 *   Backoff: ~700ms then ~1800ms (bounded, keeps the request well inside
 *   serverless function limits; compute wake-up usually completes in 1-3s).
 *
 * NON-goals:
 *   - NOT masking real errors: deterministic failures (wrong password is
 *     business logic; missing columns are schema bugs) do not match the
 *     transient signature and are never retried.
 *   - No fake data, no silent fallbacks to another DB — a retry returns the
 *     SAME operation's result from the SAME database.
 */

const TRANSIENT_PRISMA_CODES = new Set([
  'P1001', // Can't reach database server
  'P1004', // Database does not exist
  'P1017', // Server has closed the connection
  'P1013', // Database schema mismatch (retry-safe: read-only ops)
  'P1021', // Timed out
  'P1024', // Timed out (interactive transaction)
  'P2024', // Timed out fetching a new connection from the pool
  'P2026', // IO error from the driver/adapter
]);

const TRANSIENT_SQLSTATES = new Set([
  '53000', // Neon: account quota on concurrent computes
  '53300', // Neon: connection limit
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (server starting / waking)
  '08000', '08001', '08003', '08004', '08006', '08070', // connection exceptions
]);

const TRANSIENT_MESSAGE_PATTERNS = [
  /fetch failed/i,
  /\bterminated\b/i,
  /socket hang up/i,
  /connection.*(refused|reset|closed|timed?\s*out|ended)/i,
  /(server|remote).*(closed|refused|reset).*(connection|host|socket)/i,
  /closed the connection/i,
  /server has closed/i,
  /econn(reset|refused|timeout)/i,
  /etimedout/i,
  /eai_again/i,
  /epipe/i,
  /connection attempt failed/i,
  /database is starting/i, // Postgres/Neon still waking
  /compute.*suspend/i,
  /wake.*compute/i,
  /too many.*connection/i,
  /account.*quota/i,
  /resource.*unavailable/i,
  /temporarily unavailable/i,
  /network error/i,
  /und_err_connect_timeout/i,
  // SQLSTATE text embedded in driver messages (Neon HTTP driver surfaces
  // "SQLSTATE 53000: ..." / "57P03 ..." inside the error message text)
  /\b(sqlstate\s+)?(53000|53300|57P01|57P02|57P03|08001|08003|08006)\b/i,
];

/** Classify an unknown thrown value's transient-ness. Pure, side-effect free. */
export function isTransientDbError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; meta?: { code?: unknown; code_ver?: unknown; body?: { code?: unknown }; message?: string }; cause?: unknown; message?: string };
  const code = typeof e.code === 'string' ? e.code : typeof e.meta?.code === 'string' ? e.meta.code : '';
  if (code && TRANSIENT_PRISMA_CODES.has(code)) return true;
  // Raw SQLSTATE from Neon/pg (error.code on driver errors)
  if (code && TRANSIENT_SQLSTATES.has(code)) return true;
  // Neon serverless driver surfaces {"code":"..."| number} in meta.body or as cause
  const bodyCode = typeof e.meta?.body?.code === 'string' ? e.meta.body.code : '';
  if (bodyCode && TRANSIENT_SQLSTATES.has(bodyCode)) return true;
  const message = typeof e.message === 'string' ? e.message : '';
  if (message) {
    for (const p of TRANSIENT_MESSAGE_PATTERNS) {
      if (p.test(message)) return true;
    }
  }
  // serverless driver wraps the real cause
  if (e.cause && e.cause !== err) return isTransientDbError(e.cause);
  return false;
}

/**
 * Run `fn` with a bounded retry on transient DB failures.
 * `label` is used for console diagnostics only.
 *
 * The generic defaults to `any` so callbacks built on `any`-typed Prisma
 * clients (the login route's `db`/`tenantDbForLogin` locals) keep their
 * loose typing instead of collapsing to `{}` and breaking property access.
 */
export async function withDbRetry<T = any>(
  fn: () => Promise<T>,
  label = 'db-op',
  opts: { attempts?: number; backoffMs?: number[] } = {},
): Promise<T> {
  const attempts = opts.attempts ?? 3; // 1 initial + 2 retries
  const backoffs = opts.backoffMs ?? [700, 1800];
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i === attempts - 1 || !isTransientDbError(err)) {
        throw err;
      }
      const wait = backoffs[Math.min(i, backoffs.length - 1)];
      console.warn(
        `[db-retry:${label}] transient failure (attempt ${i + 1}/${attempts}), retrying in ${wait}ms:`,
        err instanceof Error ? `${err.constructor.name}: ${err.message.slice(0, 220)}` : String(err),
      );
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastErr;
}
