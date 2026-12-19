'use client';
/* =========================================================================
 * UpcomingMeetings — dashboard list fed by the shared store.
 * ======================================================================= */
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarDays, Clock, MapPin, MoreVertical, ChevronRight } from 'lucide-react';
import { useApp } from '../DataProvider';
import type { Meeting } from '@/lib/meetings/types';
import { getUpcomingByPhase } from '@/lib/meetings/status';
import { fmtRange, fmtDateShort, weekday, meetingLocation } from '@/lib/meetings/utils';
import { FacePile, Menu } from '../ui';

export default function UpcomingMeetings({ onOpenMeeting }: { onOpenMeeting: (m: Meeting) => void }) {
  const { db, actions, now } = useApp();
  const router = useRouter();
  const [menuFor, setMenuFor] = useState<string | null>(null);
  if (!db) return null;
  const list = getUpcomingByPhase(db.meetings, now).slice(0, 4);

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm blue">
          <CalendarDays size={13} />
        </span>
        <h3>Upcoming Meetings</h3>
        <span className="spacer" />
        <button className="link" onClick={() => router.push('/meetings/all')}>
          View All <ChevronRight size={10} />
        </button>
      </div>
      {list.length === 0 && <div className="empty">No upcoming meetings — schedule one!</div>}
      {list.map((m) => {
        const room = db.rooms.find((r) => r.id === m.roomId);
        return (
          <div className="meet-row" key={m.id} style={{ position: 'relative' }} onClick={() => onOpenMeeting(m)}>
            <div className="date-badge">
              <b>{fmtDateShort(m.date).split(' ')[0].toUpperCase()}</b>
              <span>{m.date.slice(-2)}</span>
              <small>{weekday(m.date).toUpperCase()}</small>
            </div>
            <div className="meet-info">
              <div className="meet-title">{m.title}</div>
              <div className="meet-meta">
                <span className="m">
                  <Clock size={11} />
                  <span className="mt">{fmtRange(m.startTime, m.endTime)}</span>
                </span>
                <span className="m">
                  <MapPin size={11} />
                  <span className="mt">{meetingLocation(m, room?.name)}</span>
                </span>
              </div>
            </div>
            <FacePile ids={m.participantIds} employees={db.employees} />
            {/* Reference behaviour: any meeting with a link shows the green
             * Join button (no time-window gating) and joins the call directly
             * in a new tab. */}
            {m.meetingLink ? (
              <button
                className="btn-join"
                onClick={(e) => {
                  e.stopPropagation();
                  window.open(m.meetingLink, '_blank', 'noopener,noreferrer');
                }}
              >
                ▶ Join
              </button>
            ) : (
              <button
                className="btn-details"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMeeting(m);
                }}
              >
                View Details <ChevronRight size={9} />
              </button>
            )}
            <button
              className="kebab"
              onClick={(e) => {
                e.stopPropagation();
                setMenuFor(menuFor === m.id ? null : m.id);
              }}
            >
              <MoreVertical size={15} />
            </button>
            {menuFor === m.id && (
              <Menu
                items={[
                  { label: 'View Details', onClick: () => onOpenMeeting(m) },
                  { label: 'Edit / Reschedule', onClick: () => onOpenMeeting(m) },
                  { label: 'Cancel Meeting', onClick: () => actions.cancelMeeting(m.id) },
                  { label: 'Delete', danger: true, onClick: () => actions.deleteMeeting(m.id) },
                ]}
                onClose={() => setMenuFor(null)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
