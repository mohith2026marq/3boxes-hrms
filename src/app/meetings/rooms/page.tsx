'use client';
/* =========================================================================
 * /meetings/rooms — All Meeting Rooms: every registered room, live
 * availability today, room details + booking history with edit/cancel.
 * ======================================================================= */
import React, { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DoorOpen, Users, Check, CalendarDays, Clock, ChevronRight, Pencil, Trash2, Info, MapPin } from 'lucide-react';
import { useApp } from '@/components/meetings/DataProvider';
import type { Room, RoomBooking } from '@/lib/meetings/types';
import PageBanner from '@/components/meetings/PageBanner';
import { Modal } from '@/components/meetings/ui';
import { fmtDate, fmtRange, fmtTime, roomConflict, toMin, fromMin, todayYMD } from '@/lib/meetings/utils';

const TIME_OPTIONS = (() => {
  const out: string[] = [];
  for (let h = 0; h < 24; h++) for (const m of [0, 30]) out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  return out;
})();
const DURATIONS = [30, 60, 90, 120, 180];
const PURPOSES = ['Team Discussion', 'Client Presentation', 'Interview', 'Workshop', 'Training', 'Brainstorming', 'Review'];

export default function AllRoomsPage() {
  return (
    <React.Suspense fallback={<div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>}>
      <AllRooms />
    </React.Suspense>
  );
}

function AllRooms() {
  const { db, actions } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const [detail, setDetail] = useState<string | null>(params.get('focus'));
  const [editBk, setEditBk] = useState<RoomBooking | null>(null);
  const [bkDate, setBkDate] = useState(todayYMD());
  const [bkStart, setBkStart] = useState('10:00');
  const [bkDur, setBkDur] = useState(60);
  const [bkPurpose, setBkPurpose] = useState('Team Discussion');
  const [bkInvite, setBkInvite] = useState(true);

  if (!db) return <div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>;
  const today = todayYMD();
  const room = db.rooms.find((r) => r.id === detail) ?? null;

  const history = room
    ? db.bookings
        .filter((b) => b.roomId === room.id)
        .sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))
    : [];

  const meetingsForRoom = room ? db.meetings.filter((m) => m.roomId === room.id && m.status !== 'cancelled') : [];

  const saveEdit = () => {
    if (!editBk) return;
    actions.updateBooking(editBk.id, {
      roomId: editBk.roomId,
      date: bkDate,
      startTime: bkStart,
      endTime: fromMin(toMin(bkStart) + bkDur),
      purpose: bkPurpose,
      sendInvite: bkInvite,
      bookedById: editBk.bookedById,
    });
    setEditBk(null);
  };

  return (
    <div className="content">
      <PageBanner
        icon={<DoorOpen size={22} />}
        title="Meeting Rooms"
        subtitle="All registered rooms, live availability and booking history."
        buttonLabel="Book Meeting Room"
        onButtonClick={() => router.push('/meetings/book-room')}
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: 14, alignItems: 'stretch' }}>
        {db.rooms.map((r) => {
          const busy = roomConflict(r.id, { date: today, startTime: '00:00', endTime: '23:59' }, db.meetings, db.bookings);
          return (
            <div key={r.id} className="card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              <div style={{ position: 'relative', flex: 'none' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.image} alt={r.name} style={{ width: '100%', height: 130, objectFit: 'cover', display: 'block' }} />
                <span className="bdg" style={{ position: 'absolute', top: 8, right: 8, background: '#fff', color: busy ? '#ea8b0b' : 'var(--green-deep)', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <i style={{ width: 6, height: 6, borderRadius: '50%', background: busy ? '#f59e0b' : '#22c55e', display: 'inline-block' }} />
                  {busy ? 'Busy Today' : 'Available Today'}
                </span>
              </div>
              <div style={{ padding: 12, display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 800 }}>{r.name}</div>
                <div style={{ margin: '7px 0', fontSize: 11, color: 'var(--muted)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Users size={12} /> {r.capacity} seats
                  </span>
                  {r.facilities.slice(0, 3).map((fac) => (
                    <span key={fac} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Check size={11} /> {fac}
                    </span>
                  ))}
                </div>
                <div style={{ background: '#f6f7f9', borderRadius: 9, padding: '7px 9px', fontSize: 10.5, color: 'var(--muted)', minHeight: 34, display: 'flex', alignItems: 'center' }}>{r.description}</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 10 }}>
                  <button className="btn primary sm" style={{ flex: 1, height: 32, paddingTop: 0, paddingBottom: 0 }} onClick={() => router.push(`/meetings/book-room?roomId=${r.id}`)}>
                    <CalendarDays size={12} /> Book
                  </button>
                  <button className="btn ghost sm" style={{ flex: 1, height: 32, paddingTop: 0, paddingBottom: 0 }} onClick={() => setDetail(r.id)}>
                    Details
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ------- room detail modal: details + booking history ------- */}
      {room && (
        <Modal
          wide
          icon={<span className="tile sm purple"><DoorOpen size={13} /></span>}
          title={room.name}
          onClose={() => {
            setDetail(null);
            setEditBk(null);
          }}
        >
          <div style={{ display: 'flex', gap: 13, flexWrap: 'wrap' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={room.image} alt={room.name} style={{ width: 180, height: 130, objectFit: 'cover', borderRadius: 10, flex: 'none' }} />
            <div style={{ flex: 1, minWidth: 200 }}>
              <div className="drow">
                <span className="k"><MapPin size={13} /> Location</span>
                <span className="v">{room.location ? `${room.location} · ${room.name}` : room.name}</span>
              </div>
              <div className="drow">
                <span className="k"><Users size={13} /> Capacity</span>
                <span className="v">{room.capacity} seats</span>
              </div>
              <div className="drow">
                <span className="k"><Info size={13} /> Facilities</span>
                <span className="v">{room.facilities.join(', ')}</span>
              </div>
              <div className="drow">
                <span className="k"><Clock size={13} /> Occupied today</span>
                <span className="v">
                  {meetingsForRoom.filter((m) => m.date === today).length + history.filter((b) => b.date === today).length} slot(s)
                </span>
              </div>
              <div className="drow">
                <span className="k"><Info size={13} /> Notes</span>
                <span className="v" style={{ fontWeight: 500 }}>{room.description}</span>
              </div>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12.5, fontWeight: 800, margin: '4px 0 8px' }}>Booking history & upcoming reservations</div>
            {history.length === 0 && <div className="empty">No reservations yet for this room.</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {history.map((b) => {
                const who = db.employees.find((e) => e.id === b.bookedById);
                const future = b.date >= today;
                return (
                  <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 10, border: '1px solid var(--border)', borderRadius: 10, padding: '8px 11px' }}>
                    <span className={`bdg ${future ? 'blue' : 'slate'}`}>{future ? 'Upcoming' : 'Past'}</span>
                    <div style={{ flex: 1, minWidth: 0, fontSize: 11.5 }}>
                      <b>{b.purpose}</b>
                      <span style={{ color: 'var(--muted)', fontSize: 10.5 }}>
                        {' '}
                        — {fmtDate(b.date)} · {fmtRange(b.startTime, b.endTime)} · by {who?.name}
                      </span>
                      {b.meetingId && <span className="bdg violet" style={{ marginLeft: 6 }}>linked to meeting</span>}
                    </div>
                    {future && (
                      <>
                        <button
                          className="btn ghost sm"
                          onClick={() => {
                            setEditBk(b);
                            setBkDate(b.date);
                            setBkStart(b.startTime);
                            setBkDur(toMin(b.endTime) - toMin(b.startTime));
                            setBkPurpose(b.purpose);
                            setBkInvite(b.sendInvite);
                          }}
                        >
                          <Pencil size={12} />
                        </button>
                        <button className="btn danger sm" onClick={() => actions.cancelBooking(b.id)}>
                          <Trash2 size={12} />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {editBk && (
            <div style={{ border: '1px solid #c9dcfb', background: 'var(--blue-soft)', borderRadius: 12, padding: 13 }}>
              <b style={{ fontSize: 12.5 }}>Edit reservation</b>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10, marginTop: 9 }}>
                <div className="field">
                  <label>Date</label>
                  <div className="inp">
                    <input type="date" value={bkDate} min={today} onChange={(e) => setBkDate(e.target.value)} />
                  </div>
                </div>
                <div className="field">
                  <label>Start</label>
                  <div className="inp">
                    <select value={bkStart} onChange={(e) => setBkStart(e.target.value)}>
                      {TIME_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {fmtTime(t)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label>Duration</label>
                  <div className="inp">
                    <select value={bkDur} onChange={(e) => setBkDur(Number(e.target.value))}>
                      {DURATIONS.map((d) => (
                        <option key={d} value={d}>
                          {d < 60 ? `${d} min` : d === 60 ? '1 Hour' : `${Math.floor(d / 60)} hr`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label>Purpose</label>
                  <div className="inp">
                    <select value={bkPurpose} onChange={(e) => setBkPurpose(e.target.value)}>
                      {PURPOSES.map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 9, marginTop: 11 }}>
                <button className="btn primary sm" onClick={saveEdit}>
                  Save changes
                </button>
                <button className="btn ghost sm" onClick={() => setEditBk(null)}>
                  Discard
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
