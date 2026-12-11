import { NextRequest, NextResponse } from 'next/server';
import { getAuthInfo } from '@/lib/companyScope';

/* Shared authorization for the /api/ai-interview family.
 *
 * Two access paths:
 *   • HR users (dashboard) — standard JWT via getAuthHeaders(); role must be
 *     an HR/admin-equivalent role.
 *   • Candidates — no account; they hold a per-invitation 32-byte token
 *     (the /interview/<token> link). Candidate endpoints validate that token
 *     against a non-expired invitation instead of a session.
 */

/** Roles permitted to manage AI-interview sets/invitations/sessions/evaluations. */
export const HR_INTERVIEW_ROLES = new Set([
  'super_admin', 'tenant_admin', 'ceo', 'admin',
  'company_hr_admin', 'hr_admin', 'hrhead', 'recruitmenthead',
  'recruiter', 'recruiter_admin',
]);

/** 401 response — no valid auth on an endpoint that needs it. */
export function json401(msg = 'Authentication required') {
  return NextResponse.json({ error: msg }, { status: 401 });
}

/**
 * Returns null when the caller is an authenticated HR user (route may
 * proceed), or a 401/403 NextResponse the route should return directly.
 */
export async function requireHrUser(req: NextRequest): Promise<NextResponse | null> {
  const user = await getAuthInfo(req);
  if (!user) return json401();
  if (!HR_INTERVIEW_ROLES.has((user.role || '').toLowerCase())) {
    return NextResponse.json({ error: 'HR admin access required for this operation' }, { status: 403 });
  }
  return null;
}
