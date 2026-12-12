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

const MOBILE_QUERY = '(max-width: 900px)';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [sbOpen, setSbOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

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
