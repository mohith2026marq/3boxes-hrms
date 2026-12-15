'use client';
/* =========================================================================
 * AppShell — sidebar + topbar + toasts around every page.
 *
 * The hamburger button in the topbar drives BOTH navigation states:
 *   • mobile  — slides the sidebar drawer in/out (as before)
 *   • desktop — collapses the sidebar to an icon rail (labels hidden) and
 *              gives the main content the freed width; clicking again
 *              restores the full sidebar with its labels.
 * ======================================================================= */
import React, { useEffect, useState } from 'react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { Toasts } from './ui';
import { useAuthStore } from '@/store/authStore';

const MOBILE_QUERY = '(max-width: 900px)';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [sbOpen, setSbOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  /* Signed-in user for the header avatar (Issue 4) and the sidebar profile
   * block + logout (Issue 3) — the SAME /api/auth/me-backed auth store every
   * other HRMS module uses. The module previously never hydrated it, so the
   * header fell back to a hardcoded "Tenant Admin" text with no photo. */
  const authUser = useAuthStore((s) => s.user);
  const fetchUser = useAuthStore((s) => s.fetchUser);
  useEffect(() => {
    if (!authUser) fetchUser().catch(() => {});
  }, [authUser, fetchUser]);

  useEffect(() => {
    const mql = window.matchMedia(MOBILE_QUERY);
    const apply = () => {
      const mobile = mql.matches;
      setIsMobile(mobile);
      if (mobile) setCollapsed(false); // the drawer always opens fully expanded
    };
    apply();
    mql.addEventListener('change', apply);
    return () => mql.removeEventListener('change', apply);
  }, []);

  const onMenu = () => {
    if (isMobile) setSbOpen((v) => !v);
    else setCollapsed((v) => !v);
  };

  return (
    <div className="app meetings-root">
      <Sidebar open={sbOpen} collapsed={collapsed} onClose={() => setSbOpen(false)} />
      <div className="main">
        <Topbar onMenu={onMenu} />
        {children}
        <Toasts />
      </div>
    </div>
  );
}
