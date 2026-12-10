'use client';
/* =========================================================================
 * Topbar — prototype design with a FUNCTIONAL global search across meetings,
 * employees, rooms, minutes and action items; notifications bell shows
 * real upcoming meetings and overdue actions from the shared store.
 * ======================================================================= */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Search, Building2, Sparkles, Maximize2, LayoutGrid, Mail, Bell, ChevronDown, Menu, CalendarDays, Clock, DoorOpen, FileText, ListChecks, Users } from 'lucide-react';
import { useApp } from './DataProvider';
import { getUpcomingMeetings } from '@/lib/meetings/store';
import { fmtDate, fmtRange, todayYMD } from '@/lib/meetings/utils';

export default function Topbar({ onMenu }: { onMenu: () => void }) {
  const router = useRouter();
  const { db, toast } = useApp();
  const [q, setQ] = useState('');
  const [showRes, setShowRes] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setShowRes(false);
        setShowNotif(false);
      }
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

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
    const upcoming = getUpcomingMeetings(db).slice(0, 3);
    const overdue = db.actionItems.filter((a) => a.status !== 'completed' && a.dueDate < todayYMD()).slice(0, 3);
    return { upcoming, overdue };
  }, [db]);

  const go = (href: string) => {
    setShowRes(false);
    setQ('');
    router.push(href);
  };

  return (
    <header className="topbar">
      <button className="icon-btn menu-btn" aria-label="Open menu" onClick={onMenu}>
        <Menu size={15} />
      </button>
      <Link href="/" className="tb-brand">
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

      <div className="tb-right">
        <button className="tb-company" onClick={() => toast('Workspace switcher is available in the full product.', 'info')}>
          <Building2 size={13} />
          TechCorp Global
          <ChevronDown size={10} className="chev" />
        </button>
        <button className="ai-center" onClick={() => toast('AI Center will be connected in the full application.', 'info')}>
          <Sparkles size={13} />
          AI Center
          <ChevronDown size={10} className="chev" />
        </button>
        <button className="icon-btn hide-mobile" aria-label="Fullscreen" onClick={() => toast('Fullscreen toggle is available in the full product.', 'info')}>
          <Maximize2 size={15} />
        </button>
        <button className="icon-btn hide-mobile" aria-label="Apps" onClick={() => toast('App launcher is available in the full product.', 'info')}>
          <LayoutGrid size={15} />
        </button>
        <button className="icon-btn hide-mobile" aria-label="Mail" onClick={() => toast('Mail module is outside this prototype.', 'info')}>
          <Mail size={15} />
        </button>
        <button className="icon-btn" aria-label="Notifications" onClick={() => setShowNotif((v) => !v)}>
          <Bell size={15} />
          <span className="bump">{notifData.upcoming.length + notifData.overdue.length}</span>
          {showNotif && (
            <div className="drop-panel" style={{ right: 0, top: 44 }}>
              <div className="drop-head">Notifications</div>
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
            </div>
          )}
        </button>
        <div className="tb-user" onClick={() => toast('Signed in as Tenant Admin (prototype).', 'info')}>
          <div className="avatar" style={{ background: 'linear-gradient(135deg,#0ea5e9,#22c55e)' }}>
            TA<span className="dot" />
          </div>
          <div className="who">
            <b>Tenant Admin</b>
            <small>HR Administrator</small>
          </div>
          <ChevronDown size={10} className="chev" />
        </div>
      </div>
    </header>
  );
}
