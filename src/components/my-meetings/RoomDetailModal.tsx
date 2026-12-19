'use client';
/* =========================================================================
 * RoomDetailModal — read-only meeting-room details for the Employee-Side
 * Meetings module. Opens from the View button on a room card and shows
 * everything the database carries for the room: name, photo, description,
 * seating capacity, facilities (features), location and availability
 * (upcoming + recent reservations and meetings that use the room).
 * Employees can never add, edit or remove rooms — that stays in the Admin
 * module; this view is purely informational.
 * ======================================================================= */
import React from 'react';
import { MapPin, Users, CalendarDays, Info, DoorOpen, Clock, CheckCircle2 } from 'lucide-react';
import type { Room } from '@/lib/meetings/types';
import { fmtDate, fmtRange } from '@/lib/meetings/utils';
import { Modal } from './ui';

export interface RoomScheduleRow {
  label: string;
  when: string;
  past: boolean;
  byMeeting: boolean;
}

export default function RoomDetailModal({
  room,
  rows,
  onClose,
}: {
  room: Room;
  rows: RoomScheduleRow[];
  onClose: () => void;
}) {
  const upcoming = rows.filter((r) => !r.past);
  const past = rows.filter((r) => r.past).slice(-5).reverse();

  return (
    <Modal
      title={room.name}
      icon={
        <span className="tile sm purple">
          <DoorOpen size={13} />
        </span>
      }
      onClose={onClose}
      wide
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <img className="my-room-detail-photo" src={room.image} alt={room.name} />

        <dl className="my-room-detail-grid">
          <dt>Capacity</dt>
          <dd>
            <Users size={12} style={{ stroke: 'var(--faint)' }} /> {room.capacity} seats
          </dd>

          {room.location && (
            <>
              <dt>Location</dt>
              <dd>
                <MapPin size={12} style={{ stroke: 'var(--faint)' }} /> {room.location}
              </dd>
            </>
          )}

          <dt>Status</dt>
          <dd>
            {room.isActive === false ? (
              <span className="bdg slate">Retired</span>
            ) : (
              <span className="bdg green">
                <CheckCircle2 size={9} /> Available for booking
              </span>
            )}
          </dd>

          <dt>Description</dt>
          <dd style={{ display: 'block', color: 'var(--muted)', lineHeight: 1.5 }}>{room.description || '—'}</dd>

          <dt>Facilities &amp; Features</dt>
          <dd>
            {room.facilities.length > 0 ? (
              room.facilities.map((f) => <span className="chip" key={f} style={{ cursor: 'default' }}>{f}</span>)
            ) : (
              <span style={{ color: 'var(--muted)' }}>—</span>
            )}
          </dd>
        </dl>

        <div style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 11 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 7 }}>
            <CalendarDays size={13} style={{ stroke: 'var(--blue)' }} />
            <span style={{ fontSize: 11.5, fontWeight: 800 }}>Availability Information</span>
            <span className="spacer" />
            <span className="bdg blue">{upcoming.length} upcoming</span>
          </div>
          {upcoming.length === 0 && (
            <div className="empty" style={{ padding: '14px 10px' }}>No upcoming reservations for this room.</div>
          )}
          {upcoming.map((r, i) => (
            <div
              key={`${r.label}-${i}`}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0',
                borderBottom: i < upcoming.length - 1 ? '1px dashed var(--border)' : 'none',
              }}
            >
              <span className={`bdg ${r.byMeeting ? 'purple' : 'blue'}`}>{r.byMeeting ? 'Meeting' : 'Booked'}</span>
              <span style={{ fontSize: 10.5, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
              <span style={{ fontSize: 9.5, color: 'var(--muted)', flex: 'none' }}>{r.when}</span>
            </div>
          ))}
          {past.length > 0 && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '8px 0 3px', fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.05em' }}>
                <Clock size={10} /> RECENT RESERVATIONS
              </div>
              {past.map((r, i) => (
                <div
                  key={`p-${r.label}-${i}`}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', opacity: 0.6 }}
                >
                  <span className="bdg slate">{r.byMeeting ? 'Meeting' : 'Booked'}</span>
                  <span style={{ fontSize: 10.5, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
                  <span style={{ fontSize: 9.5, color: 'var(--muted)', flex: 'none' }}>{r.when}</span>
                </div>
              ))}
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, padding: '2px 2px 0', fontSize: 10, color: 'var(--faint)' }}>
          <Info size={12} style={{ stroke: 'var(--faint)', flex: 'none', marginTop: 1 }} />
          <span>
            Read-only view — rooms and reservations are managed by your administrator. The rooms will be booked
            automatically when a meeting is scheduled.
          </span>
        </div>
      </div>
    </Modal>
  );
}

export function roomScheduleRows(
  room: Room,
  bookings: { roomId: string; date: string; startTime: string; endTime: string; purpose: string }[],
  meetings: { roomId: string | null; date: string; startTime: string; endTime: string; title: string; status: string; organizerId?: string }[],
  organizerName?: (id: string) => string | undefined
): RoomScheduleRow[] {
  /* Keep the RAW date (YYYY-MM-DD) on every row so the past/upcoming split
   * compares real dates, not the formatted display string. */
  const rows: (RoomScheduleRow & { raw: string })[] = [];
  for (const b of bookings) {
    if (b.roomId !== room.id) continue;
    rows.push({ label: b.purpose, when: `${fmtDate(b.date)} · ${fmtRange(b.startTime, b.endTime)}`, past: false, byMeeting: false, raw: b.date });
  }
  for (const m of meetings) {
    if (m.roomId !== room.id || m.status === 'cancelled') continue;
    const who = organizerName?.(m.organizerId ?? '') || 'Meeting';
    rows.push({ label: `${m.title} — ${who}`, when: `${fmtDate(m.date)} · ${fmtRange(m.startTime, m.endTime)}`, past: false, byMeeting: true, raw: m.date });
  }
  rows.sort((a, b) => (a.raw < b.raw ? -1 : a.raw > b.raw ? 1 : a.raw === b.raw ? (a.byMeeting ? 1 : -1) : 0));
  const today = new Date().toISOString().slice(0, 10);
  for (const r of rows) r.past = r.raw < today;
  return rows.map((r) => ({ label: r.label, when: r.when, past: r.past, byMeeting: r.byMeeting }));
}
