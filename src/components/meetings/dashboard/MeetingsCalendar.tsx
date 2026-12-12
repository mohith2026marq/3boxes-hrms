'use client';
/* =========================================================================
 * MeetingsCalendar — Day / Week / Month / Year views + Today's Meetings
 * panel, all driven by the shared store.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import { useApp } from '../DataProvider';
import type { Meeting } from '@/lib/meetings/types';
import { meetingPhase, canJoinNow, PHASE_BADGES, type NowParts } from '@/lib/meetings/status';
import { fmtRange, fmtTime, todayYMD, meetingLocation, parseISO, ymd } from '@/lib/meetings/utils';

type View = 'day' | 'week' | 'month' | 'year';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dots(m: Meeting, now: NowParts) {
  const phase = meetingPhase(m, now);
  return phase === 'completed' ? 'dot-green' : phase === 'cancelled' || phase === 'missed' ? 'dot-red' : 'dot-blue';
}

function meetingsOn(list: Meeting[], iso: string) {
  return list.filter((m) => m.date === iso && m.status !== 'cancelled').sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function Chip({ m, onOpen, now }: { m: Meeting; onOpen: (m: Meeting) => void; now: NowParts }) {
  const phase = meetingPhase(m, now);
  const style =
    phase === 'completed' || phase === 'ongoing'
      ? { bg: 'var(--green-soft)', fg: 'var(--green-deep)', border: '#b5ecd0' }
      : phase === 'missed'
      ? { bg: '#fdf0ef', fg: 'var(--red)', border: '#f6d5d2' }
      : { bg: 'var(--blue-soft)', fg: 'var(--blue)', border: '#c9dcfb' };
  return (
    <button
      onClick={() => onOpen(m)}
      style={{
        display: 'block', width: '100%', textAlign: 'left', background: style.bg, color: style.fg,
        borderRadius: 7, padding: '4px 6px', fontSize: 9, fontWeight: 700,
        border: `1px solid ${style.border}`,
        marginBottom: 4, overflow: 'hidden', cursor: 'pointer',
        whiteSpace: 'nowrap', textOverflow: 'ellipsis',
      }}
      title={`${m.title} · ${fmtRange(m.startTime, m.endTime)}`}
    >
      {fmtTime(m.startTime)} {m.title}
    </button>
  );
}

export default function MeetingsCalendar({ onOpenMeeting }: { onOpenMeeting: (m: Meeting) => void }) {
  const { db, now } = useApp();
  const [view, setView] = useState<View>('month');
  const [cursor, setCursor] = useState(() => new Date()); // anchor date for the current view
  const meetings = useMemo(() => db?.meetings ?? [], [db]);
  if (!db) return null;

  // "Today" follows the COMPANY clock (server/tenant timezone), not the browser's.
  const today = now.date || todayYMD();
  const shift = (dir: 1 | -1) => {
    const d = new Date(cursor);
    if (view === 'day') d.setDate(d.getDate() + dir);
    if (view === 'week') d.setDate(d.getDate() + 7 * dir);
    if (view === 'month') d.setMonth(d.getMonth() + dir);
    if (view === 'year') d.setFullYear(d.getFullYear() + dir);
    setCursor(d);
  };

  const label = (() => {
    if (view === 'day') return cursor.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
    if (view === 'week') {
      const dow = cursor.getDay();
      const start = new Date(cursor);
      start.setDate(cursor.getDate() - (dow === 0 ? 6 : dow - 1));
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }
    if (view === 'month') return cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    return String(cursor.getFullYear());
  })();

  /* ------------------------------ month cells ---------------------------- */
  const monthCells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = new Date(first);
    const shift = first.getDay(); // Sun-start grid as in the prototype
    start.setDate(first.getDate() - shift);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return { iso: ymd(d), inMonth: d.getMonth() === cursor.getMonth(), isSunday: d.getDay() === 0 };
    });
  }, [cursor]);

  /* ------------------------------ week days ------------------------------ */
  const weekDays = useMemo(() => {
    const dow = cursor.getDay();
    const start = new Date(cursor);
    start.setDate(cursor.getDate() - (dow === 0 ? 6 : dow - 1));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return { iso: ymd(d), label: d.getDate(), wd: WD[d.getDay()] };
    });
  }, [cursor]);

  /* ------------------------------ day agenda ------------------------------ */
  const dayList = meetingsOn(meetings, ymd(cursor));
  const dayHours = (() => {
    if (dayList.length === 0) return [];
    const minH = Math.min(...dayList.map((m) => Number(m.startTime.split(':')[0])));
    const maxH = Math.max(...dayList.map((m) => Number(m.endTime.split(':')[0])));
    const from = Math.max(0, minH - 1);
    const to = Math.min(23, maxH);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  })();

  /* ------------------------------ year grid ------------------------------- */
  const yearMonths = useMemo(
    () =>
      Array.from({ length: 12 }, (_, mo) => {
        const first = new Date(cursor.getFullYear(), mo, 1);
        const lead = first.getDay();
        const dim = new Date(cursor.getFullYear(), mo + 1, 0).getDate();
        return { mo, first, lead, dim };
      }),
    [cursor]
  );

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm blue">
          <CalendarDays size={13} />
        </span>
        <h3>Meetings Calendar</h3>
        <span className="spacer" />
        <div className="cal-nav">
          <button onClick={() => shift(-1)} aria-label="Previous">
            <ChevronLeft size={11} />
          </button>
          <span className="mon">{label}</span>
          <button onClick={() => shift(1)} aria-label="Next">
            <ChevronRight size={11} />
          </button>
          <button onClick={() => setCursor(new Date())} style={{ width: 'auto', padding: '0 7px', fontSize: 9.5, fontWeight: 700 }}>
            Today
          </button>
        </div>
        <div className="seg">
          {(['day', 'week', 'month', 'year'] as View[]).map((v) => (
            <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="cal-wrap">
        <div className="cal-main">
          {view === 'month' && (
            <div className="cal-grid">
              {WD.map((w) => (
                <div key={w} className={`wd${w === 'Sun' ? ' sun' : ''}`}>
                  {w.toUpperCase()}
                </div>
              ))}
              {monthCells.map((c) => {
                const on = meetingsOn(meetings, c.iso);
                const isToday = c.iso === today;
                return (
                  <button
                    key={c.iso}
                    className={`day${c.inMonth ? '' : ' dim'}${isToday ? ' today' : ''}`}
                    onClick={() => {
                      setCursor(parseISO(c.iso));
                      setView('day');
                    }}
                    title={on.length ? `${on.length} meeting${on.length > 1 ? 's' : ''}` : undefined}
                  >
                    {Number(c.iso.slice(-2))}
                    {on.length > 0 && (
                      <span className="dd">
                        {on.slice(0, 3).map((m) => (
                          <i key={m.id} className={dots(m, now)} />
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {view === 'week' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 6, padding: '4px 2px' }}>
              {weekDays.map((d) => {
                const on = meetingsOn(meetings, d.iso);
                return (
                  <div key={d.iso} style={{ minWidth: 0, borderLeft: d.iso === today ? '2px solid var(--blue-deep)' : '1px solid #f0f3f8', borderRadius: 6, padding: '4px 4px 2px' }}>
                    <div style={{ textAlign: 'center', fontSize: 10, fontWeight: 800, color: d.iso === today ? 'var(--blue)' : 'var(--ink)' }}>
                      {d.wd} <span style={{ color: 'var(--muted)' }}>{d.label}</span>
                    </div>
                    <div style={{ marginTop: 5 }}>
                      {on.slice(0, 4).map((m) => (
                        <Chip key={m.id} m={m} onOpen={onOpenMeeting} now={now} />
                      ))}
                      {on.length > 4 && <span style={{ fontSize: 8.5, color: 'var(--faint)', fontWeight: 700 }}>+{on.length - 4} more</span>}
                      {on.length === 0 && <span style={{ fontSize: 8.5, color: '#c3ccd8' }}>—</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {view === 'day' && (
            <div>
              {dayList.length === 0 && <div className="empty">No meetings on {cursor.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}.</div>}
              {dayHours.length > 0 && (
                <div style={{ border: '1px solid #f0f3f8', borderRadius: 10, overflow: 'hidden' }}>
                  {dayHours.map((h, i) => {
                    const slot = meetingsOn(meetings, ymd(cursor)).filter((m) => Number(m.startTime.split(':')[0]) === h);
                    return (
                      <div key={h} style={{ display: 'flex', borderBottom: i < dayHours.length - 1 ? '1px solid #f0f3f8' : 'none', minHeight: 40 }}>
                        <div style={{ width: 56, flex: 'none', textAlign: 'center', fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, paddingTop: 12 }}>
                          {String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0')}:00 {h >= 12 ? 'PM' : 'AM'}
                        </div>
                        <div style={{ flex: 1, padding: '5px 7px', background: h % 2 ? '#fbfcff' : '#fff', display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {slot.length === 0 ? (
                            <span style={{ fontSize: 9, color: '#d5dbe5' }}>—</span>
                          ) : (
                            slot.map((m) => (
                              <button
                                key={m.id}
                                onClick={() => onOpenMeeting(m)}
                                style={{
                                  display: 'flex', alignItems: 'center', gap: 8,
                                  background: meetingPhase(m, now) === 'completed' || meetingPhase(m, now) === 'ongoing' ? 'var(--green-soft)' : meetingPhase(m, now) === 'missed' ? '#fdf0ef' : 'var(--blue-soft)',
                                  border: `1px solid ${meetingPhase(m, now) === 'completed' || meetingPhase(m, now) === 'ongoing' ? '#b5ecd0' : meetingPhase(m, now) === 'missed' ? '#f6d5d2' : '#c9dcfb'}`,
                                  borderRadius: 8, padding: '5px 9px', cursor: 'pointer', textAlign: 'left',
                                }}
                              >
                                <span style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--ink)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.title}</span>
                                <span style={{ fontSize: 9.5, color: 'var(--muted)', fontWeight: 600, flex: 'none' }}>{fmtRange(m.startTime, m.endTime)}</span>
                                <MapPin size={10} style={{ stroke: 'var(--faint)', flex: 'none' }} />
                                <span style={{ fontSize: 9, color: 'var(--muted)', flex: 'none', maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {meetingLocation(m, db.rooms.find((r) => r.id === m.roomId)?.name)}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {view === 'year' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, padding: '2px 0' }}>
              {yearMonths.map((y) => (
                <div key={y.mo} style={{ border: '1px solid #f0f3f8', borderRadius: 9, padding: 7, cursor: 'pointer' }} onClick={() => { setCursor(new Date(cursor.getFullYear(), y.mo, 1)); setView('month'); }}>
                  <div style={{ fontSize: 10.5, fontWeight: 800, marginBottom: 5, color: y.mo === new Date().getMonth() && cursor.getFullYear() === new Date().getFullYear() ? 'var(--blue)' : 'var(--ink)' }}>
                    {new Date(cursor.getFullYear(), y.mo, 1).toLocaleDateString('en-US', { month: 'long' })}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 2 }}>
                    {WD.map((w) => (
                      <span key={w} style={{ fontSize: 6.5, color: 'var(--faint)', fontWeight: 800, textAlign: 'center' }}>
                        {w[0]}
                      </span>
                    ))}
                    {Array.from({ length: y.lead }, (_, i) => (
                      <span key={`l${i}`} />
                    ))}
                    {Array.from({ length: y.dim }, (_, i) => {
                      const iso = `${cursor.getFullYear()}-${String(y.mo + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
                      const on = meetingsOn(meetings, iso);
                      return (
                        <span key={iso} style={{ position: 'relative', fontSize: 8, color: 'var(--muted)', textAlign: 'center', fontWeight: iso === today ? 800 : 500, lineHeight: '14px' }}>
                          {i + 1}
                          {on.length > 0 && (
                            <i
                              style={{ position: 'absolute', bottom: 0, left: '50%', transform: 'translateX(-50%)', width: 3, height: 3, borderRadius: '50%', background: meetingPhase(on[0], now) === 'completed' ? '#16a34a' : meetingPhase(on[0], now) === 'missed' ? '#ef4444' : '#3b82f6' }}
                            />
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* -------- Today's Meetings panel -------- */}
        <div className="today-panel">
          <div className="tp-head">
            <h4>Today&apos;s Meetings</h4>
            <span className="tp-pill">Today</span>
          </div>
          {meetingsOn(meetings, today).length === 0 && <div className="tp-item"><span style={{ fontSize: 10.5, color: 'var(--muted)' }}>No meetings today — enjoy the focus time.</span></div>}
          {meetingsOn(meetings, today).map((m) => (
            <div className="tp-item" key={m.id}>
              <div className="t">
                <i className={meetingPhase(m, now) === 'completed' || meetingPhase(m, now) === 'ongoing' ? 'g' : ''} style={meetingPhase(m, now) === 'missed' ? { background: 'var(--red)' } : undefined} />
                {m.title}
              </div>
              <div className="when">{fmtRange(m.startTime, m.endTime)} · {meetingLocation(m, db.rooms.find((r) => r.id === m.roomId)?.name)}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginLeft: 14 }}>
                {m.meetingLink && canJoinNow(m, now) && (
                  <button className="btn-join2" onClick={() => onOpenMeeting(m)}>
                    Join
                  </button>
                )}
                <span className={`bdg ${PHASE_BADGES[meetingPhase(m, now)].cls}`}>{PHASE_BADGES[meetingPhase(m, now)].label}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
