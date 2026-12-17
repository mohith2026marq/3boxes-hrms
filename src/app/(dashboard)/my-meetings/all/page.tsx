'use client';
/* =========================================================================
 * /my-meetings/all — All MY Meetings (only meetings the signed-in employee
 * participates in). Search, status, type and date-range filters, invitation
 * responses, and a read-only details dialog. No edit / delete / schedule —
 * those live with the administrator.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarCheck, ChevronRight } from 'lucide-react';
import type { Meeting, MeetingType } from '@/lib/meetings/types';
import { meetingPhase, PHASE_BADGES, type MeetingPhase } from '@/lib/meetings/status';
import { fmtRange, fmtDate, fmtDateShort, weekday, meetingLocation } from '@/lib/meetings/utils';
import PageBanner from '@/components/meetings/PageBanner';
import MeetingDetailModal from '@/components/my-meetings/MeetingDetailModal';
import RsvpControls from '@/components/my-meetings/RsvpControls';
import { useMyMeetings } from '@/components/my-meetings/MyDataProvider';
import { FacePile } from '@/components/my-meetings/ui';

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

export default function AllMyMeetingsPage() {
  return (
    <React.Suspense fallback={<div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div>}>
      <AllMyMeetings />
    </React.Suspense>
  );
}

function AllMyMeetings() {
  const { db, now, loading } = useMyMeetings();
  const router = useRouter();
  const params = useSearchParams();
  const view = params.get('view');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<MeetingPhase | 'all'>('all');
  const [type, setType] = useState<MeetingType | 'all'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [modalMeeting, setModalMeeting] = useState<Meeting | null>(null);
  const [showFilters, setShowFilters] = useState(true);

  const invByMeeting = useMemo(
    () => new Map((db?.invitations || []).map((i) => [i.meetingId, i])),
    [db]
  );

  const list = useMemo(() => {
    if (!db) return [];
    let arr = [...(db.meetings || [])];
    if (view === 'invitations') arr = arr.filter((m) => invByMeeting.get(m.id)?.status === 'invited');
    if (q.trim()) arr = arr.filter((m) => m.title.toLowerCase().includes(q.trim().toLowerCase()));
    if (status !== 'all') arr = arr.filter((m) => meetingPhase(m, now) === status);
    if (type !== 'all') arr = arr.filter((m) => m.type === type);
    if (from) arr = arr.filter((m) => m.date >= from);
    if (to) arr = arr.filter((m) => m.date <= to);
    return arr.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  }, [db, q, status, type, from, to, view, now, invByMeeting]);

  if (loading && !db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div>;
  if (!db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Could not load your meetings.</div>;

  const activeFilters = (status !== 'all' ? 1 : 0) + (type !== 'all' ? 1 : 0) + (from ? 1 : 0) + (to ? 1 : 0) + (view === 'invitations' ? 1 : 0);

  return (
    <>
      <PageBanner
        icon={<CalendarCheck size={22} />}
        title="All Meetings"
        subtitle="Every meeting you are invited to — respond, review details, join."
        buttonLabel="My Invitations"
        onButtonClick={() => router.push(view === 'invitations' ? '/my-meetings/all' : '/my-meetings/all?view=invitations')}
      />

      <div className="card" style={{ padding: 13 }}>
        <div className="fbar">
          <div className="inp" style={{ flex: '1 1 220px' }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width={14} height={14}>
              <circle cx="11" cy="11" r="7" />
              <path d="m21 21-4.5-4.5" />
            </svg>
            <input placeholder="Search my meetings…" value={q} onChange={(e) => setQ(e.target.value)} />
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
          {view === 'invitations' && (
            <button className="btn soft sm" onClick={() => router.push('/my-meetings/all')}>
              ✕ Invitations view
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
                if (view === 'invitations') router.push('/my-meetings/all');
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
          <h3>My Meetings ({list.length})</h3>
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
                <th>My Response</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((m) => {
                const room = (db.rooms || []).find((r) => r.id === m.roomId);
                const invitation = invByMeeting.get(m.id);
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
                      <FacePile ids={m.participantIds} employees={db.employees || []} />
                    </td>
                    <td>
                      {invitation ? (
                        <RsvpControls meetingId={m.id} current={invitation.status} compact />
                      ) : (
                        <span className="bdg slate">—</span>
                      )}
                    </td>
                    <td>
                      <span className={`bdg ${PHASE_BADGES[meetingPhase(m, now)].cls}`}>
                        {PHASE_BADGES[meetingPhase(m, now)].label}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn-details" onClick={() => setModalMeeting(m)}>
                        Details <ChevronRight size={9} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {list.length === 0 && (
                <tr>
                  <td colSpan={8}>
                    <div className="empty">
                      {view === 'invitations' ? 'No invitations awaiting your response.' : 'No meetings match the current filters.'}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalMeeting && <MeetingDetailModal meeting={modalMeeting} onClose={() => setModalMeeting(null)} />}
    </>
  );
}
