'use client';
/* =========================================================================
 * Sidebar — matches the approved prototype design (navy rail, green
 * active pill, NEW badge on Meetings Dashboard).
 * ======================================================================= */
import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home, LayoutGrid, Boxes, Users, MessageSquare, Phone, Mail, Share2, ClipboardList,
  BookOpen, Folder, CalendarPlus, CalendarCheck, DoorOpen, FileText, ListChecks,
  Settings, Bell, ChevronDown, Zap, RotateCcw,
} from 'lucide-react';
import { useApp } from './DataProvider';

interface NavEntry {
  label: string;
  href: string;
  icon: React.ReactNode;
  badge?: string;
}

const TOP: NavEntry[] = [
  { label: 'Home', href: '/', icon: <Home size={13} /> },
  { label: 'Dashboard', href: '/dashboard', icon: <LayoutGrid size={13} /> },
  { label: 'Modules', href: '/modules', icon: <Boxes size={13} /> },
];

const COLLABORATION: NavEntry[] = [
  { label: 'Collaboration Hub', href: '/collaboration', icon: <Users size={13} /> },
  { label: 'Chat', href: '/collaboration/chat', icon: <MessageSquare size={13} /> },
  { label: 'Calls', href: '/collaboration/calls', icon: <Phone size={13} /> },
  { label: 'Email', href: '/email', icon: <Mail size={13} /> },
  { label: 'Social Feed', href: '/social-feed', icon: <Share2 size={13} /> },
  { label: 'Surveys & Polls', href: '/collaboration', icon: <ClipboardList size={13} /> },
  { label: 'Knowledge Base', href: '/docs', icon: <BookOpen size={13} /> },
  { label: 'Files', href: '/file-manager', icon: <Folder size={13} /> },
];

const MEETINGS: NavEntry[] = [
  { label: 'Meetings Dashboard', href: '/meetings', icon: <CalendarPlus size={13} />, badge: 'NEW' },
  { label: 'All Meetings', href: '/meetings/all', icon: <CalendarCheck size={13} /> },
  { label: 'Meeting Rooms', href: '/meetings/rooms', icon: <DoorOpen size={13} /> },
  { label: 'Meeting Minutes', href: '/meetings/minutes', icon: <FileText size={13} /> },
  { label: 'Action Items', href: '/meetings/actions', icon: <ListChecks size={13} /> },
];

const SETTINGS: NavEntry[] = [
  { label: 'Collaboration Settings', href: '/collaboration/settings', icon: <Settings size={13} /> },
  { label: 'Notifications', href: '/notifications', icon: <Bell size={13} /> },
];

function Item({ entry, active }: { entry: NavEntry; active: boolean }) {
  return (
    <Link className={`nav-item${active ? ' active' : ''}`} href={entry.href} title={entry.label}>
      {entry.icon}
      <span>{entry.label}</span>
      {entry.badge && <em className="badge-new">{entry.badge}</em>}
    </Link>
  );
}

function ResetDemoLink() {
  const { actions } = useApp();
  return (
    <button
      onClick={() => actions.resetDemoData()}
      title="Restore the original sample dataset"
      style={{ background: 'none', border: 'none', color: '#5d7590', fontSize: 8, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, padding: 0, textDecoration: 'underline' }}
    >
      <RotateCcw size={8} /> Reset demo data
    </button>
  );
}

export default function Sidebar({ open, collapsed = false, onClose }: { open: boolean; collapsed?: boolean; onClose: () => void }) {
  const path = usePathname() || '';
  const isActive = (href: string) => (href === '/' ? path === '/' : path === href);
  const [collOpen, setCollOpen] = useState(true);
  const [meetOpen, setMeetOpen] = useState(true);

  return (
    <>
      {open && <div className="sb-mask" onClick={onClose} />}
      <aside className={`sidebar${open ? ' open' : ''}${collapsed ? ' collapsed' : ''}`}>
        {/* Brand goes to the authenticated dashboard — never the login page. */}
        <Link href="/dashboard" className="brand" onClick={onClose} title="Go to dashboard">
          <div className="brand-badge">3B</div>
          <div className="brand-name">
            <b>
              3Boxes <span>HRMS</span>
            </b>
            <small>People · Process · Technology</small>
          </div>
        </Link>
        <div className="sb-scroll">
          {TOP.map((e) => (
            <Item key={e.label} entry={e} active={isActive(e.href)} />
          ))}
          <div className="sb-section" onClick={() => setCollOpen((v) => !v)}>
            COLLABORATION
            <ChevronDown size={10} style={{ transform: collOpen ? 'none' : 'rotate(-90deg)' }} />
          </div>
          {collOpen &&
            COLLABORATION.map((e) => (
              <Item key={e.label} entry={e} active={false} />
            ))}
          <div className="sb-section" onClick={() => setMeetOpen((v) => !v)}>
            MEETINGS
            <ChevronDown size={10} style={{ transform: meetOpen ? 'none' : 'rotate(-90deg)' }} />
          </div>
          {meetOpen &&
            MEETINGS.map((e) => (
              <Item key={e.label} entry={e} active={isActive(e.href)} />
            ))}
          <div className="sb-section">SETTINGS <ChevronDown size={10} /></div>
          {SETTINGS.map((e) => (
            <Item key={e.label} entry={e} active={false} />
          ))}
        </div>
        <div className="sb-user">
          <div className="avatar" style={{ background: 'linear-gradient(135deg,#0ea5e9,#22c55e)' }}>
            TA<span className="dot" />
          </div>
          <div className="who">
            <b>Tenant Admin</b>
            <small>HR Administrator</small>
          </div>
        </div>
        <div className="sb-foot">
          <Zap size={9} fill="#5d7590" />
          Powered by 3Boxes HRMS
          <span style={{ display: 'block', marginTop: 4 }}>
            <ResetDemoLink />
          </span>
        </div>
      </aside>
    </>
  );
}
