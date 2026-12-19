'use client';
/* =========================================================================
 * /my-meetings/rooms — Meeting Rooms, read-only: capacity, facilities,
 * location, photo and availability. Employees cannot add, edit or remove
 * rooms (server-enforced RBAC) — this is a browsing and availability view
 * only. Each card carries a View button that opens the full read-only room
 * details (photo, description, capacity, facilities, location and the
 * upcoming/past reservation list).
 *
 * The cards sit in ONE uniform responsive grid (my-rooms-grid) so every
 * room is exactly the same width and height — consistent photos, one-line
 * names, aligned meta rows, a fixed two-line description area and a footer
 * pinned to the bottom of every card.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { DoorOpen, MapPin, Users, Clock, Eye, CalendarDays } from 'lucide-react';
import PageBanner from '@/components/meetings/PageBanner';
import { useMyMeetings } from '@/components/my-meetings/MyDataProvider';
import RoomDetailModal, { roomScheduleRows } from '@/components/my-meetings/RoomDetailModal';

export default function MeetingRoomsPage() {
  const { db, loading } = useMyMeetings();
  const [viewRoomId, setViewRoomId] = useState<string | null>(null);

  const rooms = useMemo(() => db?.rooms ?? [], [db]);

  const availability = useMemo(() => {
    if (!db) return new Map<string, ReturnType<typeof roomScheduleRows>>();
    const map = new Map<string, ReturnType<typeof roomScheduleRows>>();
    const organizerName = (id: string) => (db.employees || []).find((e) => e.id === id)?.name;
    for (const room of rooms) {
      map.set(room.id, roomScheduleRows(room, db.bookings || [], db.meetings || [], organizerName));
    }
    return map;
  }, [db, rooms]);

  if (loading && !db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading rooms…</div>;
  if (!db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Could not load meeting rooms.</div>;

  const viewRoom = rooms.find((r) => r.id === viewRoomId);
  const viewRows = viewRoom ? availability.get(viewRoom.id) || [] : [];

  return (
    <>
      <PageBanner
        icon={<DoorOpen size={22} />}
        title="Meeting Rooms"
        subtitle="Browse rooms, capacities, facilities and upcoming reservations."
      />

      <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: 13 }}>
        <span className="hint" style={{ fontSize: 10.5 }}>
          Read-only view — rooms and reservations are managed by your administrator. The rooms will be booked automatically when a meeting is scheduled.
        </span>
      </div>

      <div className="my-rooms-grid">
        {rooms.map((room) => {
          const rows = availability.get(room.id) || [];
          const upcoming = rows.filter((r) => !r.past);
          return (
            <div className="card" key={room.id}>
              <div className="my-room-photo">
                <img className="ph" src={room.image} alt={room.name} />
              </div>
              <div className="my-room-body">
                <div className="my-room-name">{room.name}</div>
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
                <p className="my-room-desc">{room.description || 'No description available for this room.'}</p>
                <div className="chips-row" style={{ marginTop: 6 }}>
                  {room.facilities.map((f) => (
                    <span className="chip" key={f} style={{ cursor: 'default' }}>
                      {f}
                    </span>
                  ))}
                </div>
                <div className="my-room-foot">
                  <Clock size={11} style={{ stroke: 'var(--faint)' }} />
                  <span style={{ fontSize: 10.5, color: 'var(--muted)', flex: 1, minWidth: 0 }}>
                    {upcoming.length === 0 ? 'No upcoming reservations' : `${upcoming.length} upcoming reservation${upcoming.length > 1 ? 's' : ''}`}
                  </span>
                  <button className="btn-details" onClick={() => setViewRoomId(room.id)}>
                    View <Eye size={10} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {rooms.length === 0 && (
          <div className="card my-rooms-empty">
            <div className="empty">
              <CalendarDays size={26} />
              No meeting rooms are registered yet.
            </div>
          </div>
        )}
      </div>

      {viewRoom && (
        <RoomDetailModal
          room={viewRoom}
          rows={viewRows}
          onClose={() => setViewRoomId(null)}
        />
      )}
    </>
  );
}
