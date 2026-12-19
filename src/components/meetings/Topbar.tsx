'use client';
/* =========================================================================
 * Topbar — functional global search across meetings, employees, rooms,
 * minutes and action items; notifications bell shows real upcoming meetings
 * and overdue actions from the shared store. Every header button performs
 * its real action (profile menu, mail route, app launcher, fullscreen, AI
 * Center, company switcher) — no prototype toasts.
 * ======================================================================= */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Search, Building2, Sparkles, Maximize2, Minimize2, LayoutGrid, Mail, Bell, ChevronDown, Menu,
  CalendarDays, Clock, DoorOpen, FileText, ListChecks, Users, LogOut, UserCircle, Settings,
  Check, Inbox, Receipt, Folder, KanbanSquare, NotebookPen, CalendarCheck, ExternalLink,
} from 'lucide-react';
import { useApp } from './DataProvider';
import { useAuthStore } from '@/store/authStore';
import { useCompanyContextStore } from '@/store/companyContextStore';
import { loggedInPhotoUrl } from '@/lib/profile-photo';
import { getUpcomingByPhase } from '@/lib/meetings/status';
import { fmtDate, fmtRange, todayYMD } from '@/lib/meetings/utils';

const ADMINISH = ['super_admin', 'tenant_admin', 'ceo', 'admin', 'hr_admin', 'company_hr_admin', 'manager'];

const APP_LINKS: { href: string; label: string; icon: React.ReactNode }[] = [
  { href: '/calendar', label: 'Calendar', icon: <CalendarDays size={13} /> },
  { href: '/todo', label: 'To Do', icon: <Check size={13} /> },
  { href: '/notes', label: 'Notes', icon: <NotebookPen size={13} /> },
  { href: '/file-manager', label: 'File Manager', icon: <Folder size={13} /> },
  { href: '/kanban', label: 'Kanban', icon: <KanbanSquare size={13} /> },
  { href: '/invoices', label: 'Invoices', icon: <Receipt size={13} /> },
  { href: '/collaboration/chat', label: 'Chat', icon: <Inbox size={13} /> },
  { href: '/meetings', label: 'Meetings', icon: <DoorOpen size={13} /> },
];

export default function Topbar({ onMenu }: { onMenu: () => void }) {
  const router = useRouter();
  const { db, toast, now, mode } = useApp();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const [q, setQ] = useState('');
  const [showRes, setShowRes] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [showApps, setShowApps] = useState(false);
  const [showUser, setShowUser] = useState(false);
  const [showCompany, setShowCompany] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);

  /* Company switcher — reuses the main HRMS context store (hydrates from
   * /api/me/context, respects tenant isolation & role permissions). */
  const {
    hydrated, hydrate, role: ctxRole, mappedCompanies, ownCompany,
    selectedCompanyId, setSelectedCompany, effectiveCompanyLabel, canSwitch,
  } = useCompanyContextStore();

  useEffect(() => { if (!hydrated) hydrate().catch(() => {}); }, [hydrated, hydrate]);

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setShowRes(false);
      if (rightRef.current && !rightRef.current.contains(e.target as Node)) {
        setShowNotif(false);
        setShowApps(false);
        setShowUser(false);
        setShowCompany(false);
      }
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  /* Real fullscreen — enter/exit + state sync with the browser. */
  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    sync();
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen().catch(() => {
        toast('Fullscreen was blocked by the browser', 'error');
      });
    }
  };

  const results = useMemo(() => {
    if (!db || q.trim().length < 1) return null;
    const t = q.trim().toLowerCase();
    const meetings = db.meetings.filter((m) => m.title.toLowerCase().includes(t)).slice(0, 4);
    const employees = db.employees.filter((e) => e.name.toLowerCase().includes(t) || e.department.toLowerCase().includes(t)).slice(0, 3);
    const rooms = db.rooms.filter((r) => r.name.toLowerCase().includes(t) || r.facilities.join(' ').toLowerCase().includes(t)).slice(0, 3);
    const minutes = db.minutesList
      .map((min) => ({ min, meet: db.meetings.find((m) => m.id === min.meetingId) }))
      .filter((x) => x.meet && x.meet.title.toLowerCase().includes(t))
      .slice(0, 3);
    const actions = db.actionItems.filter((a) => a.title.toLowerCase().includes(t)).slice(0, 3);
    return { meetings, employees, rooms, minutes, actions };
  }, [db, q]);

  const notifData = useMemo(() => {
    if (!db) return { upcoming: [], overdue: [] as { title: string; dueDate: string }[] };
    const upcoming = getUpcomingByPhase(db.meetings, now).slice(0, 3);
    const overdue = db.actionItems.filter((a) => a.status !== 'completed' && a.dueDate < (now.date || todayYMD())).slice(0, 3);
    return { upcoming, overdue };
  }, [db, now]);

  const go = (href: string) => {
    setShowRes(false);
    setQ('');
    router.push(href);
  };

  /* AI Center — the real AI Insights hub for roles allowed to see it; an
   * honest availability message for everyone else (no fake toasts). */
  const openAICenter = () => {
    if (ADMINISH.includes(user?.role || '') || ADMINISH.includes(ctxRole || '')) {
      router.push('/ai-insights');
    } else {
      toast('AI Center is available to admin and manager roles. Ask your HR admin for access.', 'info');
    }
  };

  const handleLogout = async () => {
    setShowUser(false);
    await logout();
    router.push('/login');
  };

  /* Reference design: when no specific company or group is selected the
   * switcher reads "All companies (group)" instead of the tenant name —
   * the label tenants admins see most of the time. Specific company/group
   * selections keep their real names. */
  let companyLabel: string;
  if ((user?.role || ctxRole) === 'employee') {
    companyLabel = ownCompany?.name || 'My Company';
  } else {
    companyLabel = effectiveCompanyLabel(user?.role || ctxRole);
    if (companyLabel.endsWith('(all)')) companyLabel = 'All companies (group)';
  }
  const userInitials = (user?.name || 'TA')
    .split(' ')
    .map((w) => w[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  /* Issue 4 — the same photo source every other HRMS module uses
   * (User.avatar / Employee.avatar from /api/auth/me via the auth store).
   * Only when no photo exists does the initials fallback render. */
  const photoUrl = loggedInPhotoUrl(user);

  return (
    <header className="topbar">
      <button className="icon-btn menu-btn" aria-label="Toggle sidebar" onClick={onMenu}>
        <Menu size={15} />
      </button>
      <Link href="/dashboard" className="tb-brand" title="Go to dashboard">
        <div className="brand-badge">3B</div>
        <b>
          3Boxes <span>HRMS</span>
        </b>
      </Link>

      <div className="search" ref={boxRef}>
        <Search size={13} />
        <input
          placeholder="Search modules, company, employees..."
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setShowRes(true);
          }}
          onFocus={() => setShowRes(true)}
          onKeyDown={(e) => e.key === 'Escape' && setShowRes(false)}
        />
        {showRes && results && (
          <div className="drop-panel" style={{ left: 0, right: 0, minWidth: 300 }}>
            {results.meetings.length === 0 && results.employees.length === 0 && results.rooms.length === 0 && results.minutes.length === 0 && results.actions.length === 0 && (
              <div className="drop-empty">No results for “{q}”</div>
            )}
            {results.meetings.length > 0 && (
              <div className="sr-group">
                <div className="sr-title">
                  <span className="tile sm blue">
                    <CalendarDays size={13} />
                  </span>
                  Meetings
                </div>
                {results.meetings.map((m) => (
                  <div key={m.id} className="sr-row" onClick={() => go(`/meetings/all?focus=${m.id}`)}>
                    {m.title}
                    <span className="meta">{fmtDate(m.date)}</span>
                  </div>
                ))}
              </div>
            )}
            {results.employees.length > 0 && (
              <div className="sr-group">
                <div className="sr-title">
                  <span className="tile sm green">
                    <Users size={13} />
                  </span>
                  Employees
                </div>
                {results.employees.map((e) => (
                  <div key={e.id} className="sr-row" onClick={() => go(`/meetings/all?participant=${e.id}`)}>
                    {e.name}
                    <span className="meta">{e.department}</span>
                  </div>
                ))}
              </div>
            )}
            {results.rooms.length > 0 && (
              <div className="sr-group">
                <div className="sr-title">
                  <span className="tile sm purple">
                    <DoorOpen size={13} />
                  </span>
                  Meeting Rooms
                </div>
                {results.rooms.map((r) => (
                  <div key={r.id} className="sr-row" onClick={() => go(`/meetings/rooms?focus=${r.id}`)}>
                    {r.name}
                    <span className="meta">{r.capacity} seats</span>
                  </div>
                ))}
              </div>
            )}
            {results.minutes.length > 0 && (
              <div className="sr-group">
                <div className="sr-title">
                  <span className="tile sm orange">
                    <FileText size={13} />
                  </span>
                  Meeting Minutes
                </div>
                {results.minutes.map((x) => (
                  <div key={x.min.id} className="sr-row" onClick={() => go(`/meetings/minutes?focus=${x.min.id}`)}>
                    {x.meet?.title}
                    <span className="meta">{fmtDate(x.meet!.date)}</span>
                  </div>
                ))}
              </div>
            )}
            {results.actions.length > 0 && (
              <div className="sr-group">
                <div className="sr-title">
                  <span className="tile sm blue">
                    <ListChecks size={13} />
                  </span>
                  Action Items
                </div>
                {results.actions.map((a) => (
                  <div key={a.id} className="sr-row" onClick={() => go(`/meetings/actions?focus=${a.id}`)}>
                    {a.title}
                    <span className="meta">Due {fmtDate(a.dueDate)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="tb-right" ref={rightRef}>
        {/* Company / workspace switcher — real companies from /api/me/context */}
        <div className="tb-company-wrap">
          <button className="tb-company" onClick={() => setShowCompany((v) => !v)} title="Switch company">
            <Building2 size={13} />
            <span style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {companyLabel || 'Loading…'}
            </span>
            <ChevronDown size={10} className="chev" />
          </button>
          {showCompany && (
            <div className="drop-panel" style={{ right: 0, top: 44, minWidth: 260 }}>
              <div className="drop-head">Companies</div>
              {canSwitch(user?.role || ctxRole) ? (
                <>
                  {(mappedCompanies || []).map((c) => (
                    <div
                      key={c.id}
                      className={`drop-item${selectedCompanyId === c.id ? ' on' : ''}`}
                      style={selectedCompanyId === c.id ? { background: 'var(--blue-soft)' } : undefined}
                      onClick={() => {
                        setSelectedCompany(selectedCompanyId === c.id ? null : c.id);
                        setShowCompany(false);
                      }}
                    >
                      <Building2 size={14} />
                      <div>
                        <b>{c.name}</b>
                        <span className="sub">{c.code || c.employeeCode || 'Company'}</span>
                      </div>
                      {selectedCompanyId === c.id && <Check size={12} style={{ marginLeft: 'auto' }} />}
                    </div>
                  ))}
                  <div className="drop-item" onClick={() => { setSelectedCompany(null); setShowCompany(false); }}>
                    <Building2 size={14} />
                    <div>
                      <b>All companies</b>
                      <span className="sub">Show data across the whole workspace</span>
                    </div>
                    {!selectedCompanyId && <Check size={12} style={{ marginLeft: 'auto' }} />}
                  </div>
                </>
              ) : (
                <div className="drop-empty">
                  {ownCompany ? `Your company: ${ownCompany.name}` : 'No company assigned yet.'}
                </div>
              )}
            </div>
          )}
        </div>

        <button className="ai-center" onClick={openAICenter} title="AI Center">
          <Sparkles size={13} />
          AI Center
          <ChevronDown size={10} className="chev" />
        </button>
        <button className="icon-btn hide-mobile" aria-label="Fullscreen" title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={toggleFullscreen}>
          {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        <div className="tb-apps">
          <button className="icon-btn hide-mobile" aria-label="Applications" title="Applications" onClick={() => setShowApps((v) => !v)}>
            <LayoutGrid size={15} />
          </button>
          {showApps && (
            <div className="drop-panel" style={{ right: 0, top: 44, minWidth: 250 }}>
              <div className="drop-head">HRMS Modules</div>
              {APP_LINKS.map((a) => (
                <Link key={a.href} href={a.href} className="drop-item" onClick={() => setShowApps(false)}>
                  {a.icon}
                  <div>
                    <b>{a.label}</b>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
        <Link href="/email" className="icon-btn hide-mobile" aria-label="Mail" title="Mail" style={{ display: 'inline-flex', alignItems: 'center' }}>
          <Mail size={15} />
        </Link>
        <button className="icon-btn" aria-label="Notifications" onClick={() => setShowNotif((v) => !v)}>
          <Bell size={15} />
          <span className="bump">{notifData.upcoming.length + notifData.overdue.length}</span>
          {showNotif && (
            <div className="drop-panel" style={{ right: 0, top: 44 }}>
              <div className="drop-head">
                Notifications
                {mode === 'local' && <span style={{ float: 'right', textTransform: 'none' }}>(local data)</span>}
              </div>
              {notifData.upcoming.map((m) => (
                <div key={m.id} className="drop-item" onClick={() => { setShowNotif(false); router.push(`/meetings/all?focus=${m.id}`); }}>
                  <Clock size={14} />
                  <div>
                    <b>{m.title}</b>
                    <span className="sub">
                      {fmtDate(m.date)} · {fmtRange(m.startTime, m.endTime)}
                    </span>
                  </div>
                </div>
              ))}
              {notifData.overdue.map((a) => (
                <div key={a.title} className="drop-item" onClick={() => { setShowNotif(false); router.push('/meetings/actions?filter=overdue'); }}>
                  <ListChecks size={14} />
                  <div>
                    <b>{a.title}</b>
                    <span className="sub">Overdue — was due {fmtDate(a.dueDate)}</span>
                  </div>
                </div>
              ))}
              {notifData.upcoming.length === 0 && notifData.overdue.length === 0 && <div className="drop-empty">Nothing pending — all clear.</div>}
              <Link href="/notifications" className="drop-item" onClick={() => setShowNotif(false)} style={{ borderTop: '1px solid var(--border)', background: 'var(--bg)' }}>
                <ExternalLink size={14} />
                <div>
                  <b>View all notifications</b>
                </div>
              </Link>
            </div>
          )}
        </button>
        <div className="tb-user-wrap">
          <div className="tb-user" onClick={() => setShowUser((v) => !v)} title="Profile menu">
            <div className="avatar" style={{ background: 'linear-gradient(135deg,#0ea5e9,#22c55e)' }}>
              {photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoUrl} alt={user?.name || 'Profile'} className="avatar-photo" />
              ) : (
                userInitials
              )}
              <span className="dot" />
            </div>
            <div className="who">
              <b>{user?.name || 'Tenant Admin'}</b>
              <small>{(user?.role || 'employee').replace(/_/g, ' ')}</small>
            </div>
            <ChevronDown size={10} className="chev" />
          </div>
          {showUser && (
            <div className="drop-panel" style={{ right: 0, top: 44, minWidth: 250 }}>
              <div className="drop-head" style={{ paddingBottom: 8 }}>
                {photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photoUrl} alt={user?.name || 'Profile'} className="avatar-photo" style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover', display: 'block', margin: '0 auto 6px' }} />
                ) : null}
                <b style={{ fontSize: 12, color: 'var(--ink)' }}>{user?.name || 'Signed in user'}</b>
                <span className="sub" style={{ display: 'block', textTransform: 'none' }}>{user?.email || ''}</span>
              </div>
              <Link href="/my-profile" className="drop-item" onClick={() => setShowUser(false)}>
                <UserCircle size={14} />
                <div>
                  <b>My Profile</b>
                </div>
              </Link>
              {(user?.role || '').match(/super_admin|tenant_admin|admin/) && (
                <Link href="/settings" className="drop-item" onClick={() => setShowUser(false)}>
                  <Settings size={14} />
                  <div>
                    <b>Settings</b>
                  </div>
                </Link>
              )}
              <Link href="/calendar" className="drop-item" onClick={() => setShowUser(false)}>
                <CalendarCheck size={14} />
                <div>
                  <b>My Calendar</b>
                </div>
              </Link>
              <div className="drop-item" onClick={handleLogout}>
                <LogOut size={14} />
                <div>
                  <b>Logout</b>
                  <span className="sub">Ends this session securely</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
