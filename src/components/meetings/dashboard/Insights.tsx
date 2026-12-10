'use client';
/* =========================================================================
 * Insights — donut chart of attended / missed / pending with Day / Week /
 * Month / Year filters, computed from real meeting records + attendance.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { BarChart3, ChevronDown, Trophy } from 'lucide-react';
import { useApp } from '../DataProvider';
import { getInsights } from '@/lib/meetings/store';

type Filter = 'day' | 'week' | 'month' | 'year';
const LABEL: Record<Filter, string> = { day: 'This Day', week: 'This Week', month: 'This Month', year: 'This Year' };

export default function Insights() {
  const { db } = useApp();
  const [filter, setFilter] = useState<Filter>('month');
  const [open, setOpen] = useState(false);
  const data = useMemo(() => (db ? getInsights(db, filter, db.currentUserId) : null), [db, filter]);
  if (!db || !data) return null;

  const total = data.attended + data.missed + data.pending;
  const C = 2 * Math.PI * 44;
  const seg = (n: number) => (total > 0 ? (n / total) * C : 0);
  const acc = seg(data.attended);
  const mis = seg(data.missed);
  const pen = seg(data.pending);
  const offset = (arc: number) => C - arc;

  const mood =
    data.attended + data.missed === 0
      ? { title: 'Nothing yet', text: `No resolved meetings in this ${filter === 'day' ? 'day' : filter === 'week' ? 'week' : filter === 'month' ? 'month' : 'year'}.` }
      : data.rate >= 80
      ? { title: 'Great Job!', text: `Your meeting attendance is ${data.rate}% ${LABEL[filter].replace('This ', 'this ').toLowerCase()}.` }
      : data.rate >= 60
      ? { title: 'Good Progress', text: `You attended ${data.attended} of ${data.attended + data.missed} meetings — ${data.rate}% ${LABEL[filter].replace('This ', 'this ').toLowerCase()}.` }
      : { title: 'Let’s Catch Up', text: `Attendance is ${data.rate}% ${LABEL[filter].replace('This ', 'this ').toLowerCase()} — check your missed meetings.` };

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm purple">
          <BarChart3 size={13} />
        </span>
        <h3>Meeting Insights</h3>
        <span className="spacer" />
        <span className="ins-drop" style={{ position: 'relative' }} onClick={() => setOpen((v) => !v)}>
          {LABEL[filter]} <ChevronDown size={10} />
          {open && (
            <span className="menu" style={{ top: '110%', right: 0 }}>
              {(['day', 'week', 'month', 'year'] as Filter[]).map((f) => (
                <button key={f} onClick={() => setFilter(f)} className={f === filter ? 'danger' : ''}>
                  {LABEL[f]}
                </button>
              ))}
            </span>
          )}
        </span>
      </div>
      <div className="ins-body">
        <div className="donut-row">
          <div className="donut">
            <svg width="108" height="108" viewBox="0 0 108 108">
              <circle cx="54" cy="54" r="44" fill="none" stroke="#eef2f8" strokeWidth="12" />
              {total > 0 && (
                <>
                  <path d={arcPath(54, 54, 44, C, offset(acc))} fill="none" stroke="#22c55e" strokeWidth="12" />
                  <path d={arcPath(54, 54, 44, mis, offset(acc + mis))} fill="none" stroke="#3d4c63" strokeWidth="12" />
                  <path d={arcPath(54, 54, 44, pen, offset(acc + mis + pen))} fill="none" stroke="#8b5cf6" strokeWidth="12" />
                </>
              )}
            </svg>
            <div className="donut-center">
              <b>{data.attended + data.missed > 0 ? `${data.rate}%` : '–'}</b>
              <small>
                Attendance<br />Rate
              </small>
            </div>
          </div>
          <div className="legend">
            <div className="lg">
              <i style={{ background: '#22c55e' }} />
              Attended <b>{data.attended}</b>
            </div>
            <div className="lg">
              <i style={{ background: '#3d4c63' }} />
              Missed <b>{data.missed}</b>
            </div>
            <div className="lg">
              <i style={{ background: '#8b5cf6' }} />
              Pending <b>{data.pending}</b>
            </div>
          </div>
        </div>
        <div className="reward">
          <div className="medal">
            <Trophy size={22} />
          </div>
          <b>{mood.title}</b>
          <p>{mood.text}</p>
        </div>
      </div>
    </div>
  );
}

/* SVG arc helper: draws an arc of length `len` starting at the given gap offset. */
function arcPath(cx: number, cy: number, r: number, len: number, gapFromStart: number): string {
  // start angle at 12 o'clock, clockwise
  const startA = -Math.PI / 2 + gapFromStart / r;
  const endA = startA + len / r;
  const x0 = cx + r * Math.cos(startA);
  const y0 = cy + r * Math.sin(startA);
  const x1 = cx + r * Math.cos(endA);
  const y1 = cy + r * Math.sin(endA);
  const large = len > Math.PI * r ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
