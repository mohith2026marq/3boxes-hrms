'use client';
/* =========================================================================
 * /meetings/all — All Meetings: search, date-range, status & type filters,
 * view details, edit/reschedule, cancel, delete, join, participants.
 * Status is DERIVED from the company clock (upcoming / ongoing / completed /
 * missed / cancelled) — never a stale "Scheduled" label on a meeting whose
 * window has already passed.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarCheck, ChevronRight, MoreVertical, ExternalLink, X } from 'lucide-react';
import { useApp } from '@/components/meetings/DataProvider';
import type { Meeting, MeetingType } from '@/lib/meetings/types';
import { meetingPhase, canJoinNow, PHASE_BADGES, type MeetingPhase } from '@/lib/meetings/status';
import PageBanner from '@/components/meetings/PageBanner';
import MeetingModal from '@/components/meetings/MeetingModal';
import { FacePile, Menu } from '@/components/meetings/ui';
import { fmtRange, fmtDate, fmtDateShort, weekday, meetingLocation } from '@/lib/meetings/utils';

const STATUS: (MeetingPhase | 'all')[] = ['all', 'upcoming', 'ongoing', 'completed', 'missed', 'cancelled'];
const TYPES: (MeetingType | 'all')[] = ['all', 'online', 'in-person', 'hybrid'];

const STATUS_LABEL: Record<MeetingPhase | 'all', string> = {
  all: 'All Statuses',
  upcoming: 'Scheduled',
  ongoing: 'Ongoing',
  completed: 'Completed',
  missed: 'Missed',
  cancelled: 'Cancelled',
};

export default function AllMeetingsPage() {
  return (
    <React.Suspense fallback={<div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>}>
      <AllMeetings />
    </React.Suspense>
  );
}

function AllMeetings() {
  const { db, now } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const focusId = params.get('focus');
  const participantId = params.get('participant');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<MeetingPhase | 'all'>('all');
  const [type, setType] = useState<MeetingType | 'all'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [modalMeeting, setModalMeeting] = useState<Meeting | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(true);

  React.useEffect(() => {
    if (db && focusId) {
      const m = db.meetings.find((x) => x.id === focusId);
      if (m) setModalMeeting(m);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, focusId]);

  const list = useMemo(() => {
    if (!db) return [];
    let arr = [...db.meetings];
    if (participantId) arr = arr.filter((m) => m.organizerId === participantId || m.participantIds.includes(participantId));
    if (q.trim()) arr = arr.filter((m) => m.title.toLowerCase().includes(q.trim().toLowerCase()));
    if (status !== 'all') arr = arr.filter((m) => meetingPhase(m, now) === status);
    if (type !== 'all') arr = arr.filter((m) => m.type === type);
    if (from) arr = arr.filter((m) => m.date >= from);
    if (to) arr = arr.filter((m) => m.date <= to);
    return arr.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  }, [db, q, status, type, from, to, participantId, now]);

  if (!db) return <div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>;

  const activeFilters = (status !== 'all' ? 1 : 0) + (type !== 'all' ? 1 : 0) + (from ? 1 : 0) + (to ? 1 : 0) + (participantId ? 1 : 0);

  return (
    <div className="content">
      <PageBanner
        icon={<CalendarCheck size={22} />}
        title="All Meetings"
        subtitle="Browse, filter and manage every meeting in one place."
        buttonLabel="Schedule Meeting"
        onButtonClick={() => router.push('/meetings/schedule')}
      />

      <div className="card" style={{ padding: 13 }}>
        <div className="fbar">
          <div className="inp" style={{ flex: '1 1 220px' }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width={14} height={14}>
              <circle cx="11" cy="11" r="7" />
              <path d="m21 21-4.5-4.5" />
            </svg>
            <input placeholder="Search meetings…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="inp inp-fixed" style={{ minWidth: 120 }}>
            <select value={status} onChange={(e) => setStatus(e.target.value as MeetingPhase | 'all')}>
              {STATUS.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="inp inp-fixed" style={{ minWidth: 120 }}>
            <select value={type} onChange={(e) => setType(e.target.value as MeetingType | 'all')}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === 'all' ? 'All Types' : t === 'online' ? 'Online' : t === 'in-person' ? 'In Person' : 'Hybrid'}
                </option>
              ))}
            </select>
          </div>
          <button className="btn ghost sm" onClick={() => setShowFilters((v) => !v)}>
            Date Range {activeFilters > 0 && <span className="bdg blue">{activeFilters}</span>}
          </button>
          {participantId && (
            <button className="btn soft sm" onClick={() => router.push('/meetings/all')}>
              <X size={11} /> Participant filter
            </button>
          )}
        </div>
        {showFilters && (
          <div style={{ display: 'flex', gap: 9, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="inp inp-fixed" style={{ minWidth: 150 }}>
              <span style={{ fontSize: 10.5, color: 'var(--faint)', fontWeight: 700 }}>From</span>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="inp inp-fixed" style={{ minWidth: 150 }}>
              <span style={{ fontSize: 10.5, color: 'var(--faint)', fontWeight: 700 }}>To</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            <button
              className="link"
              onClick={() => {
                setFrom('');
                setTo('');
                setStatus('all');
                setType('all');
                setQ('');
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <span className="tile sm blue">
            <CalendarCheck size={13} />
          </span>
          <h3>Meetings ({list.length})</h3>
          <span className="spacer" />
          <span className="hint">
            {list.filter((m) => meetingPhase(m, now) === 'upcoming').length} scheduled ·{' '}
            {list.filter((m) => meetingPhase(m, now) === 'missed').length} missed ·{' '}
            {list.filter((m) => meetingPhase(m, now) === 'completed').length} completed
          </span>
        </div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                <th>Meeting</th>
                <th>Time</th>
                <th>Type / Location</th>
                <th>Participants</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((m) => {
                const room = db.rooms.find((r) => r.id === m.roomId);
                return (
                  <tr key={m.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="date-badge" style={{ width: 36, height: 36 }}>
                          <b style={{ fontSize: 6.5 }}>{fmtDateShort(m.date).split(' ')[0].toUpperCase()}</b>
                          <span style={{ fontSize: 13 }}>{m.date.slice(-2)}</span>
                          <small style={{ fontSize: 5.5 }}>{weekday(m.date).toUpperCase()}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="t-title" style={{ cursor: 'pointer' }} onClick={() => setModalMeeting(m)}>
                        {m.title}
                      </div>
                      <div className="t-sub">{m.department}</div>
                    </td>
                    <td>
                      <div style={{ whiteSpace: 'nowrap' }}>{fmtRange(m.startTime, m.endTime)}</div>
                      <div className="t-sub">{fmtDate(m.date)}</div>
                    </td>
                    <td>
                      <span className={`bdg ${m.type === 'online' ? 'violet' : m.type === 'hybrid' ? 'amber' : 'green'}`}>
                        {m.type === 'online' ? 'Online' : m.type === 'in-person' ? 'In Person' : 'Hybrid'}
                      </span>
                      <div className="t-sub" style={{ marginTop: 3 }}>
                        {meetingLocation(m, room?.name)}
                      </div>
                    </td>
                    <td>
                      <FacePile ids={m.participantIds} employees={db.employees} />
                    </td>
                    <td>
                      <span className={`bdg ${PHASE_BADGES[meetingPhase(m, now)].cls}`}>
                        {PHASE_BADGES[meetingPhase(m, now)].label}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', position: 'relative' }}>
                        {m.meetingLink && canJoinNow(m, now) && (
                          <button className="btn-join" onClick={() => setModalMeeting(m)}>
                            ▶ Join
                          </button>
                        )}
                        <button className="btn-details" onClick={() => setModalMeeting(m)}>
                          Details <ChevronRight size={9} />
                        </button>
                        <button className="kebab" onClick={() => setMenuFor(menuFor === m.id ? null : m.id)}>
                          <MoreVertical size={15} />
                        </button>
                        {menuFor === m.id && (
                          <Menu
                            items={[
                              { label: 'View Details', onClick: () => setModalMeeting(m) },
                              { label: 'Open meeting link', onClick: () => window.open(m.meetingLink!, '_blank', 'noopener'), icon: <ExternalLink size={13} /> },
                            ]}
                            onClose={() => setMenuFor(null)}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {list.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <div className="empty">No meetings match the current filters.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalMeeting && <MeetingModal meeting={modalMeeting} onClose={() => setModalMeeting(null)} />}
    </div>
  );
}
