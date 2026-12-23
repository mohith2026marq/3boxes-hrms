'use client';
/* =========================================================================
 * MeetingsCalendar — Day / Week / Month views of MY meetings with the
 * "Today's Meetings" panel, all driven by the employee-scoped my/state
 * snapshot. Meeting days are highlighted with phase-colored dots; clicking
 * a day opens its agenda. Derived from the admin module's calendar so the
 * design language is identical.
 *
 * Meeting Invitations feature: every meeting chip also shows the signed-in
 * employee's OWN invitation response status (Accepted / Rejected /
 * Tentative / Pending Response) — visibility is NEVER dependent on having
 * accepted: pending and rejected meetings stay on the calendar so the
 * employee can still respond or review details.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import type { Meeting } from '@/lib/meetings/types';
import { meetingPhase, canJoinNow, PHASE_BADGES, type NowParts } from '@/lib/meetings/status';
import { fmtRange, fmtTime, todayYMD, meetingLocation, parseISO, ymd } from '@/lib/meetings/utils';
import { useMyMeetings } from './MyDataProvider';

type View = 'day' | 'week' | 'month';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* RSVP chip (Meeting Invitations) — the signed-in employee's own invitation
 * response. Organizer-attended meetings (no invitation row) show nothing. */
export type MyRsvp = 'accepted' | 'declined' | 'tentative' | 'invited' | null;

export function rsvpStyle(r: MyRsvp): { cls: string; label: string; mark: string } {
  if (r === 'accepted') return { cls: 'green', label: 'Accepted', mark: '✓' };
  if (r === 'declined') return { cls: 'red', label: 'Rejected', mark: '✕' };
  if (r === 'tentative') return { cls: 'blue', label: 'Tentative', mark: '~' };
  return { cls: 'amber', label: 'Pending Response', mark: '?' };
}

function dots(m: Meeting, now: NowParts) {
  const phase = meetingPhase(m, now);
  return phase === 'completed' ? 'dot-green' : phase === 'cancelled' || phase === 'missed' ? 'dot-red' : 'dot-blue';
}

function meetingsOn(list: Meeting[], iso: string) {
  return list.filter((m) => m.date === iso && m.status !== 'cancelled').sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function Chip({ m, onOpen, now, rsvp }: { m: Meeting; onOpen: (m: Meeting) => void; now: NowParts; rsvp: MyRsvp }) {
  const phase = meetingPhase(m, now);
  const style =
    phase === 'completed' || phase === 'ongoing'
      ? { bg: 'var(--green-soft)', fg: 'var(--green-deep)', border: '#b5ecd0' }
      : phase === 'missed'
      ? { bg: '#fdf0ef', fg: 'var(--red)', border: '#f6d5d2' }
      : { bg: 'var(--blue-soft)', fg: 'var(--blue)', border: '#c9dcfb' };
  const rs = rsvpStyle(rsvp);
  return (
    <button
      onClick={() => onOpen(m)}
      style={{
        display: 'flex', alignItems: 'center', gap: 4, width: '100%', textAlign: 'left', background: style.bg, color: style.fg,
        borderRadius: 7, padding: '4px 6px', fontSize: 9, fontWeight: 700,
        border: `1px solid ${style.border}`,
        marginBottom: 4, overflow: 'hidden', cursor: 'pointer',
      }}
      title={`${m.title} · ${fmtRange(m.startTime, m.endTime)} · ${rsvp === null ? 'Organizing' : `Your response: ${rs.label}`}`}
    >
      <span
        style={{ flex: 'none', width: 12, height: 12, borderRadius: 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 8, fontWeight: 800, background: '#fff', color: 'var(--ink)' }}
        aria-label={`Your response: ${rsvp === null ? 'Organizing' : rs.label}`}
      >
        {rsvp === null ? '★' : rs.mark}
      </span>
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fmtTime(m.startTime)} {m.title}</span>
    </button>
  );
}

export default function MeetingsCalendar({ onOpenMeeting }: { onOpenMeeting: (m: Meeting) => void }) {
  const { db, now } = useMyMeetings();
  const [view, setView] = useState<View>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const meetings = useMemo(() => db?.meetings ?? [], [db]);
  /* My own invitation response per meeting (Meeting Invitations feature). */
  const rsvpOf = useMemo(
    () => (m: Meeting): MyRsvp => {
      const inv = (db?.invitations || []).find((i) => i.meetingId === m.id && i.employeeId === db?.currentUserId);
      return (inv?.status as MyRsvp) ?? null;
    },
    [db]
  );
  if (!db) return null;

  const today = now.date || todayYMD();
  const shift = (dir: 1 | -1) => {
    const d = new Date(cursor);
    if (view === 'day') d.setDate(d.getDate() + dir);
    if (view === 'week') d.setDate(d.getDate() + 7 * dir);
    if (view === 'month') d.setMonth(d.getMonth() + dir);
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
    return cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  })();

  /* ------------------------------ month cells ---------------------------- */
  const monthCells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = new Date(first);
    const lead = first.getDay(); // Sun-start grid
    start.setDate(first.getDate() - lead);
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

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm blue">
          <CalendarDays size={13} />
        </span>
        <h3>My Meetings Calendar</h3>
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
          {(['day', 'week', 'month'] as View[]).map((v) => (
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
                        <Chip key={m.id} m={m} onOpen={onOpenMeeting} now={now} rsvp={rsvpOf(m)} />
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
                            slot.map((m) => {
                              const rsvp = rsvpOf(m);
                              const rs = rsvpStyle(rsvp);
                              return (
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
                                  {/* My response status (Meeting Invitations) */}
                                  <span className={`bdg ${rs.cls}`} style={{ flex: 'none' }} title={rsvp === null ? 'You are organizing this meeting' : `Your response: ${rs.label}`}>
                                    {rsvp === null ? 'Organizer' : rs.label}
                                  </span>
                                  <span style={{ fontSize: 9.5, color: 'var(--muted)', fontWeight: 600, flex: 'none' }}>{fmtRange(m.startTime, m.endTime)}</span>
                                  <MapPin size={10} style={{ stroke: 'var(--faint)', flex: 'none' }} />
                                  <span style={{ fontSize: 9, color: 'var(--muted)', flex: 'none', maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {meetingLocation(m, (db.rooms || []).find((r) => r.id === m.roomId)?.name)}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* -------- Today's Meetings panel -------- */}
        <div className="today-panel">
          <div className="tp-head">
            <h4>Today&apos;s Meetings</h4>
            <span className="tp-pill">Today</span>
          </div>
          {meetingsOn(meetings, today).length === 0 && (
            <div className="tp-item">
              <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>No meetings today — enjoy the focus time.</span>
            </div>
          )}
          {meetingsOn(meetings, today).map((m) => {
            const rsvp = rsvpOf(m);
            const rs = rsvpStyle(rsvp);
            return (
              <div className="tp-item" key={m.id}>
                <div className="t">
                  <i className={meetingPhase(m, now) === 'completed' || meetingPhase(m, now) === 'ongoing' ? 'g' : ''} style={meetingPhase(m, now) === 'missed' ? { background: 'var(--red)' } : undefined} />
                  {m.title}
                </div>
                <div className="when">{fmtRange(m.startTime, m.endTime)} · {meetingLocation(m, (db.rooms || []).find((r) => r.id === m.roomId)?.name)}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginLeft: 14, flexWrap: 'wrap' }}>
                  {/* My response status (Meeting Invitations) */}
                  <span className={`bdg ${rs.cls}`} title={rsvp === null ? 'You are organizing this meeting' : `Your response: ${rs.label}`}>
                    {rsvp === null ? 'Organizer' : rs.label}
                  </span>
                  {m.meetingLink && canJoinNow(m, now) && (
                    <button className="btn-join2" onClick={() => onOpenMeeting(m)}>
                      Join
                    </button>
                  )}
                  <span className={`bdg ${PHASE_BADGES[meetingPhase(m, now)].cls}`}>{PHASE_BADGES[meetingPhase(m, now)].label}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* RSVP legend (Meeting Invitations): the calendar shows every invited
       * meeting regardless of response — this legend explains the marks. */}
      <div className="cal-legend" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '7px 12px', borderTop: '1px solid #f0f3f8', fontSize: 9.5, color: 'var(--muted)' }}>
        <span style={{ fontWeight: 800, color: 'var(--ink)' }}>Your invitation response:</span>
        <span className="bdg green">✓ Accepted</span>
        <span className="bdg red">✕ Rejected</span>
        <span className="bdg blue">~ Tentative</span>
        <span className="bdg amber">? Pending Response</span>
        <span className="bdg slate">★ Organizing</span>
      </div>
    </div>
  );
}
