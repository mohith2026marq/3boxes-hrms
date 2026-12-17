'use client';
/* =========================================================================
 * /my-meetings/rooms — Meeting Rooms, read-only: capacity, facilities,
 * location, photo and the room's upcoming reservations. Employees cannot
 * add, edit or remove rooms (server-enforced RBAC) — this is a browsing and
 * availability view only.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { DoorOpen, MapPin, Users, Clock, ChevronDown, ChevronUp } from 'lucide-react';
import { fmtDate, fmtRange, todayYMD } from '@/lib/meetings/utils';
import PageBanner from '@/components/meetings/PageBanner';
import { useMyMeetings } from '@/components/my-meetings/MyDataProvider';

export default function MeetingRoomsPage() {
  const { db, now, loading } = useMyMeetings();
  const [openRoom, setOpenRoom] = useState<string | null>(null);

  const rooms = useMemo(() => db?.rooms ?? [], [db]);

  const availability = useMemo(() => {
    if (!db) return new Map<string, { label: string; when: string; past: boolean }[]>();
    const today = now.date || todayYMD();
    const map = new Map<string, { label: string; when: string; past: boolean }[]>();
    for (const room of rooms) {
      const rows: { label: string; when: string; past: boolean }[] = [];
      for (const b of db.bookings || []) {
        if (b.roomId !== room.id) continue;
        rows.push({ label: b.purpose, when: `${fmtDate(b.date)} · ${fmtRange(b.startTime, b.endTime)}`, past: b.date < today });
      }
      for (const m of db.meetings || []) {
        if (m.roomId !== room.id || m.status === 'cancelled') continue;
        const who = (db.employees || []).find((e) => e.id === m.organizerId)?.name || 'Meeting';
        rows.push({ label: `${m.title} — ${who}`, when: `${fmtDate(m.date)} · ${fmtRange(m.startTime, m.endTime)}`, past: m.date < today });
      }
      rows.sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : 0));
      map.set(room.id, rows);
    }
    return map;
  }, [db, rooms, now]);

  if (loading && !db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading rooms…</div>;
  if (!db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Could not load meeting rooms.</div>;

  return (
    <>
      <PageBanner
        icon={<DoorOpen size={22} />}
        title="Meeting Rooms"
        subtitle="Browse rooms, capacities, facilities and upcoming reservations."
      />

      <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: 13 }}>
        <span className="hint" style={{ fontSize: 10.5 }}>
          Read-only view — rooms and reservations are managed by your administrator. The Meetings module books rooms automatically when a meeting is scheduled.
        </span>
      </div>

      <div className="screen-3col">
        {rooms.map((room) => {
          const rows = availability.get(room.id) || [];
          const upcoming = rows.filter((r) => !r.past);
          const isOpen = openRoom === room.id;
          return (
            <div className="card room-body" key={room.id}>
              <div className="room-photo" style={{ backgroundImage: `url(${room.image})`, backgroundSize: 'cover', backgroundPosition: 'center', height: 110, borderRadius: '10px 10px 0 0' }} />
              <div style={{ padding: 11 }}>
                <div className="room-name">{room.name}</div>
                <div className="room-meta">
                  <span className="m">
                    <Users size={11} />
                    <span className="mt">{room.capacity} seats</span>
                  </span>
                  {room.location && (
                    <span className="m">
                      <MapPin size={11} />
                      <span className="mt">{room.location}</span>
                    </span>
                  )}
                </div>
                {room.description && <p className="t-sub" style={{ margin: '7px 0', fontSize: 10.5 }}>{room.description}</p>}
                <div className="chips-row" style={{ marginTop: 6 }}>
                  {room.facilities.map((f) => (
                    <span className="chip" key={f}>
                      {f}
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 10 }}>
                  <Clock size={11} style={{ stroke: 'var(--faint)' }} />
                  <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                    {upcoming.length === 0 ? 'No upcoming reservations' : `${upcoming.length} upcoming reservation${upcoming.length > 1 ? 's' : ''}`}
                  </span>
                  <span className="spacer" />
                  <button
                    className="btn ghost sm"
                    onClick={() => setOpenRoom(isOpen ? null : room.id)}
                    disabled={rows.length === 0}
                  >
                    {isOpen ? 'Hide' : 'Schedule'} {isOpen ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                  </button>
                </div>
                {isOpen && (
                  <div style={{ marginTop: 8, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    {rows.length === 0 && <div className="empty">No reservations or meetings for this room yet.</div>}
                    {rows.map((r, i) => (
                      <div
                        key={i}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0',
                          opacity: r.past ? 0.55 : 1,
                          borderBottom: i < rows.length - 1 ? '1px dashed var(--border)' : 'none',
                        }}
                      >
                        <span className={`bdg ${r.past ? 'slate' : 'blue'}`}>{r.past ? 'Past' : 'Booked'}</span>
                        <span style={{ fontSize: 10.5, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
                        <span style={{ fontSize: 9.5, color: 'var(--muted)', flex: 'none' }}>{r.when}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {rooms.length === 0 && <div className="empty">No meeting rooms are registered yet.</div>}
      </div>
    </>
  );
}
