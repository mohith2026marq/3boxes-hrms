'use client';
/* =========================================================================
 * AppShell — sidebar + topbar + toasts around every page.
 * ======================================================================= */
import React, { useState } from 'react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { Toasts } from './ui';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [sbOpen, setSbOpen] = useState(false);
  return (
    <div className="app meetings-root">
      <Sidebar open={sbOpen} onClose={() => setSbOpen(false)} />
      <div className="main">
        <Topbar onMenu={() => setSbOpen(true)} />
        {children}
        <Toasts />
      </div>
    </div>
  );
}
