'use client';
/* =========================================================================
 * RoomsCarousel — dashboard card with room photo, live availability for
 * today, and Book Now / View All.
 * ======================================================================= */
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DoorOpen, ChevronRight, Users, Projector, Video, Wifi, Presentation, Snowflake, Tv, MonitorPlay } from 'lucide-react';
import { useApp } from '../DataProvider';
import { roomConflict, todayYMD } from '@/lib/meetings/utils';

/* One dedicated icon per facility label (reference design): projector /
 * video conference / Wi-Fi / whiteboard / air conditioning / TV display. */
function facilityIcon(f: string) {
  const key = f.toLowerCase();
  if (key.includes('projector')) return <Projector size={12} />;
  if (key.includes('video')) return <Video size={12} />;
  if (key.includes('wi-fi') || key.includes('wifi')) return <Wifi size={12} />;
  if (key.includes('whiteboard')) return <Presentation size={12} />;
  if (key.includes('air')) return <Snowflake size={12} />;
  if (key.includes('tv')) return <Tv size={12} />;
  return <MonitorPlay size={12} />;
}

export default function RoomsCarousel() {
  const { db } = useApp();
  const router = useRouter();
  const [idx, setIdx] = useState(0);
  if (!db || db.rooms.length === 0) return null;
  const room = db.rooms[idx];
  const today = todayYMD();
  const busyAllDay = db.meetings.some((m) => m.roomId === room.id && m.date === today && m.status !== 'cancelled') || db.bookings.some((b) => b.roomId === room.id && b.date === today);
  const nowBusy = roomConflict(room.id, { date: today, startTime: '00:00', endTime: '23:59' }, db.meetings, db.bookings);

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm purple">
          <DoorOpen size={13} />
        </span>
        <h3>Meeting Rooms</h3>
        <span className="spacer" />
        <button className="link" onClick={() => router.push('/meetings/rooms')}>
          View All <ChevronRight size={10} />
        </button>
      </div>
      <div className="room-photo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={room.image} alt={room.name} />
      </div>
      <div className="room-body">
        <div className="room-name">
          {room.name}
          <span className="avail" style={nowBusy ? { background: '#fee2e2', color: '#dc2626' } : undefined}>
            {nowBusy ? 'Busy Today' : 'Available'}
          </span>
        </div>
        <div className="room-meta">
          <span className="mi">
            <Users size={12} />
            {room.capacity}
          </span>
          {room.facilities.slice(0, 3).map((f) => (
            <span className="mi" key={f}>
              {facilityIcon(f)}
              {f}
            </span>
          ))}
        </div>
        <button className="btn-book" onClick={() => router.push(`/meetings/book-room?roomId=${room.id}`)}>
          Book Now
        </button>
        <div className="dots">
          {db.rooms.map((r, i) => (
            <i key={r.id} className={i === idx ? 'on' : ''} onClick={() => setIdx(i)} style={{ cursor: 'pointer' }} />
          ))}
        </div>
      </div>
    </div>
  );
}
