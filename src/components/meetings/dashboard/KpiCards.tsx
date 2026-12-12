'use client';
/* =========================================================================
 * KpiCards — 4 dynamic KPI cards (counts always derived from the shared
 * store; never hardcoded).
 * ======================================================================= */
import React from 'react';
import { CalendarDays, ShieldCheck, Users, Clock } from 'lucide-react';
import type { Database } from '@/lib/meetings/types';
import { getUpcomingByPhase } from '@/lib/meetings/status';
import { useApp } from '../DataProvider';
import { todayYMD, addDaysISO } from '@/lib/meetings/utils';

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

export default function KpiCards({ db }: { db: Database }) {
  const { now } = useApp();
  const upcoming = getUpcomingByPhase(db.meetings, now).length;
  const completed = db.meetings.filter((m) => m.status === 'completed').length;
  const rooms = db.rooms.length;
  const pendingActions = db.actionItems.filter((a) => a.status === 'pending').length;
  const weekAgo = addDaysISO(todayYMD(), -7);
  const addedThisWeek = db.meetings.filter((m) => m.createdAt >= `${weekAgo}T00:00`).length;

  const cards = [
    { label: 'Upcoming Meetings', num: upcoming, delta: addedThisWeek ? `${addedThisWeek} this week` : '', tile: 'blue', icon: <CalendarDays size={20} />, spark: '#3b82f6' },
    { label: 'Completed Meetings', num: completed, delta: '', tile: 'green', icon: <ShieldCheck size={20} />, spark: '#22c55e' },
    { label: 'Meeting Rooms', num: rooms, delta: '', tile: 'purple', icon: <Users size={20} />, spark: '#8b5cf6' },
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
                {c.delta && <span className="kpi-delta">↑ {c.delta}</span>}
              </div>
              <div className="kpi-label">{c.label}</div>
            </div>
          </div>
          <div className="kpi-foot">
            <Spark color={c.spark} id={`spk${i}`} />
          </div>
        </div>
      ))}
    </section>
  );
}
