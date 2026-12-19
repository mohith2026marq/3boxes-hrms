'use client';
/* =========================================================================
 * UpcomingMeetings — the signed-in employee's upcoming meetings, with
 * inline RSVP controls and a read-only View Details action.
 * ======================================================================= */
import React from 'react';
import { useRouter } from 'next/navigation';
import { CalendarDays, Clock, MapPin, ChevronRight } from 'lucide-react';
import type { Meeting } from '@/lib/meetings/types';
import { getUpcomingByPhase, canJoinNow } from '@/lib/meetings/status';
import { fmtRange, fmtDateShort, weekday, meetingLocation } from '@/lib/meetings/utils';
import { useMyMeetings } from './MyDataProvider';
import RsvpControls from './RsvpControls';
import { FacePile } from './ui';

export default function UpcomingMeetings({ onOpenMeeting }: { onOpenMeeting: (m: Meeting) => void }) {
  const { db, now } = useMyMeetings();
  const router = useRouter();
  if (!db) return null;

  const list = getUpcomingByPhase(db.meetings, now).slice(0, 4);
  const invByMeeting = new Map((db.invitations || []).map((i) => [i.meetingId, i]));

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm blue">
          <CalendarDays size={13} />
        </span>
        <h3>Upcoming Meetings</h3>
        <span className="spacer" />
        <button className="link" onClick={() => router.push('/my-meetings/all')}>
          View All <ChevronRight size={10} />
        </button>
      </div>
      <div className="my-fill">
        {list.length === 0 && (
          <div className="my-empty">
            <span className="my-empty-ico">
              <CalendarDays size={16} />
            </span>
            No upcoming meetings — you are all caught up!
          </div>
        )}
        {list.map((m) => {
        const room = (db.rooms || []).find((r) => r.id === m.roomId);
        const myInvitation = invByMeeting.get(m.id);
        return (
          <div className="meet-row" key={m.id} style={{ cursor: 'pointer' }} onClick={() => onOpenMeeting(m)}>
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
              <div style={{ marginTop: 6 }}>
                <RsvpControls meetingId={m.id} current={myInvitation?.status} compact />
              </div>
            </div>
            <FacePile ids={m.participantIds} employees={db.employees || []} />
            {m.meetingLink && canJoinNow(m, now) ? (
              <button
                className="btn-join"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMeeting(m);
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
          </div>
        );
        })}
      </div>
    </div>
  );
}
