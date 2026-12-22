'use client';
/* =========================================================================
 * KpiCards — the 4 employee summary cards (Employee-Side Meetings):
 *   Upcoming Meetings · Today's Meetings · Completed · Pending Actions
 * Counts are always derived from the scoped my/state snapshot.
 * ======================================================================= */
import React from 'react';
import { CalendarDays, CalendarCheck, ShieldCheck, Clock } from 'lucide-react';
import { getUpcomingByPhase } from '@/lib/meetings/status';
import { useMyMeetings } from './MyDataProvider';

function Spark({ color, id }: { color: string; id: string }) {
  return (
    <svg className="kpi-spark" width="58" height="24" viewBox="0 0 60 30">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".3" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M2 22 12 18 22 20 32 13 42 15 52 8 58 5 58 29 2 29Z" fill={`url(#${id})`} />
      <path d="M2 22 12 18 22 20 32 13 42 15 52 8 58 5" stroke={color} strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export default function KpiCards() {
  const { db, now } = useMyMeetings();
  if (!db) return null;

  const meetings = db.meetings || [];
  const upcomingList = getUpcomingByPhase(meetings, now);
  const upcoming = upcomingList.length;
  const todays = meetings.filter((m) => m.date === now.date && m.status !== 'cancelled').length;
  const completed = meetings.filter((m) => m.status === 'completed').length;
  const pendingActions = (db.actionItems || []).filter((a) => a.status !== 'completed').length;
  const upcomingIds = new Set(upcomingList.map((m) => m.id));
  const awaitingResponse = (db.invitations || []).filter(
    (i) => i.status === 'invited' && upcomingIds.has(i.meetingId)
  ).length;

  const cards = [
    { label: 'Upcoming Meetings', num: upcoming, delta: awaitingResponse ? `${awaitingResponse} awaiting reply` : '', tile: 'blue', icon: <CalendarDays size={20} />, spark: '#3b82f6' },
    { label: "Today's Meetings", num: todays, delta: '', tile: 'purple', icon: <CalendarCheck size={20} />, spark: '#8b5cf6' },
    { label: 'Completed Meetings', num: completed, delta: '', tile: 'green', icon: <ShieldCheck size={20} />, spark: '#22c55e' },
    { label: 'Pending Actions', num: pendingActions, delta: '', tile: 'orange', icon: <Clock size={20} />, spark: '#f59e0b' },
  ];

  return (
    <section className="kpis">
      {cards.map((c, i) => (
        <div className="kpi" key={c.label}>
          <div className="kpi-row">
            <span className={`tile ${c.tile}`}>{c.icon}</span>
            <div className="kpi-main">
              <div className="kpi-top">
                <span className="kpi-num">{c.num}</span>
                {c.delta && <span className="kpi-delta">● {c.delta}</span>}
              </div>
              <div className="kpi-label">{c.label}</div>
            </div>
          </div>
          <div className="kpi-foot">
            <Spark color={c.spark} id={`myspk${i}`} />
          </div>
        </div>
      ))}
    </section>
  );
}
