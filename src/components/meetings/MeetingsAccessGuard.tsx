'use client';
/* =========================================================================
 * MeetingsAccessGuard — route-level RBAC for the Tenant Admin Meetings
 * module (/meetings/*, including /schedule, /all, /rooms, /book-room,
 * /minutes, /actions).
 *
 * The authoritative enforcement stays on the API (src/lib/meetings/api.ts
 * already rejects every write from employee self-service roles with 403);
 * this guard closes the remaining gap the RBAC audit found: an employee
 * opening a Tenant Admin page via a DIRECT URL.
 *
 * Behaviour (mirrors the (dashboard) layout's established auth pattern —
 * it waits for the /api/auth/me-backed authStore boot, never guesses; the
 * guard itself triggers that boot, exactly like AppShell used to):
 *   • Tenant Admin / manager / HR roles  → module renders exactly as before.
 *   • Employee self-service roles        → router.replace('/my-meetings?denied=admin');
 *                                           the Employee module shows a denied banner.
 *   • Not signed in                      → the module keeps its documented
 *                                           legacy public-prototype behaviour
 *                                           (local seed data only — no tenant data),
 *                                           unchanged.
 * ======================================================================= */
import React from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { isSelfServiceRole } from '@/lib/roleAccess';

export default function MeetingsAccessGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);
  const user = useAuthStore((s) => s.user);
  const fetchUser = useAuthStore((s) => s.fetchUser);

  /* Boot the auth store OURSELVES. Historically AppShell (inside children)
   * hydrated it (`if (!authUser) fetchUser()`), but the placeholder below
   * keeps children from mounting while the role is unresolved — so without
   * this effect the boot would deadlock on "Verifying access…" forever.
   * Same one-shot pattern AppShell uses: fetch only while there is no user. */
  React.useEffect(() => {
    if (!user) fetchUser().catch(() => {});
  }, [user, fetchUser]);

  const selfService = isAuthenticated && isSelfServiceRole(user?.role);

  /* Auth check — wait for /api/auth/me (authStore boot) before deciding,
   * exactly like the (dashboard) layout's guard. */
  React.useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) return;
    if (isSelfServiceRole(user?.role)) {
      router.replace('/my-meetings?denied=admin');
    }
  }, [isLoading, isAuthenticated, user?.role, router]);

  /* Never render the admin module for a self-service role (not even a
   * first-paint flash) and never while the role is still unresolved. */
  if (isLoading || selfService) {
    return (
      <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontSize: 12, color: '#94a3b8' }}>Verifying access…</div>
      </div>
    );
  }

  return <>{children}</>;
}
