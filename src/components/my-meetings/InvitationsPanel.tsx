'use client';
/* =========================================================================
 * InvitationsPanel — meetings awaiting MY response. Admin-scheduled
 * meetings surface here as invitation cards (Employee-Side Meetings);
 * responses are written to the database and are visible to the admin.
 * ======================================================================= */
import React from 'react';
import { useRouter } from 'next/navigation';
import { CalendarPlus, ChevronRight, Clock } from 'lucide-react';
import { getUpcomingByPhase } from '@/lib/meetings/status';
import { fmtRange, fmtDateShort, weekday } from '@/lib/meetings/utils';
import { useMyMeetings } from './MyDataProvider';
import RsvpControls from './RsvpControls';

export default function InvitationsPanel() {
  const { db, now } = useMyMeetings();
  const router = useRouter();
  if (!db) return null;

  const upcomingIds = new Set(getUpcomingByPhase(db.meetings, now).map((m) => m.id));
  const pending = (db.invitations || [])
    .filter((i) => i.employeeId === db.currentUserId)
    .map((i) => ({ invitation: i, meeting: db.meetings.find((m) => m.id === i.meetingId) }))
    .filter(({ invitation, meeting }) => meeting && upcomingIds.has(meeting.id) && invitation.status === 'invited');

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm purple">
          <CalendarPlus size={13} />
        </span>
        <h3>Meeting Invitations</h3>
        <span className="spacer" />
        {pending.length > 0 && <span className="bdg amber">{pending.length} awaiting reply</span>}
      </div>
      <div className="my-fill">
        {pending.length === 0 && (
          <div className="my-empty">
            <span className="my-empty-ico">
              <CalendarPlus size={16} />
            </span>
            No invitations awaiting your response — you are all caught up.
          </div>
        )}
        {pending.slice(0, 4).map(({ invitation, meeting }) => (
        <div className="meet-row" key={invitation.id} style={{ cursor: 'default' }}>
          <div className="date-badge">
            <b>{fmtDateShort(meeting!.date).split(' ')[0].toUpperCase()}</b>
            <span>{meeting!.date.slice(-2)}</span>
            <small>{weekday(meeting!.date).toUpperCase()}</small>
          </div>
          <div className="meet-info">
            <div className="meet-title">{meeting!.title}</div>
            <div className="meet-meta">
              <span className="m">
                <Clock size={11} />
                <span className="mt">{fmtRange(meeting!.startTime, meeting!.endTime)}</span>
              </span>
            </div>
            <div style={{ marginTop: 7 }}>
              <RsvpControls meetingId={meeting!.id} current={invitation.status} compact />
            </div>
          </div>
        </div>
      ))}
      {pending.length > 4 && (
        <div style={{ padding: '6px 12px 10px' }}>
          <button className="link" onClick={() => router.push('/my-meetings/all')}>
            {pending.length - 4} more invitation{pending.length - 4 > 1 ? 's' : ''} — view all <ChevronRight size={10} />
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
