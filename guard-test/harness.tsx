/* Test harness — runs the REAL MeetingsAccessGuard + REAL authStore from the
 * repo against a stubbed window.fetch, inside a plain browser page.
 * Scenarios are driven by window.__scenario: 'unauth' | 'admin' | 'employee'.
 * The stubbed /api/auth/me returns 401 (unauth) or 200 with the scenario's
 * user JSON. BootChild replicates AppShell's exact boot effect. */
import React from 'react';
import { createRoot } from 'react-dom/client';
// REAL repo modules (resolved via repo tsconfig @/* paths):
import MeetingsAccessGuard from '@/components/meetings/MeetingsAccessGuard';
import { useAuthStore } from '@/store/authStore';

/* BootChild — replicates src/components/meetings/AppShell.tsx's boot effect
 * exactly: on mount, if there is no auth user, call fetchUser(). A visible
 * marker + mount counter expose whether the admin module stays mounted. */
let mountCount = 0;
function BootChild() {
  const authUser = useAuthStore((s) => s.user);
  const fetchUser = useAuthStore((s) => s.fetchUser);
  React.useEffect(() => {
    mountCount += 1;
    (window as any).__mounts = mountCount;
    if (!authUser) fetchUser().catch(() => {});
  }, [authUser, fetchUser]);
  return <div id="admin-module-marker">ADMIN MODULE RENDERED</div>;
}

function Root() {
  return (
    <MeetingsAccessGuard>
      <BootChild />
    </MeetingsAccessGuard>
  );
}

const el = document.getElementById('root')!;
createRoot(el).render(<Root />);
