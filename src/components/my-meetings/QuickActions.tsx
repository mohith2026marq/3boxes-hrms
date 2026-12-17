'use client';
/* =========================================================================
 * QuickActions — employee-safe shortcuts. No scheduling action is offered:
 * meetings are scheduled by admins in the full Meetings module; employees
 * respond to invitations and track their own action items.
 * ======================================================================= */
import React from 'react';
import { useRouter } from 'next/navigation';
import { CalendarCheck, DoorOpen, FileText, ListChecks, CalendarDays } from 'lucide-react';
import { useMyMeetings } from './MyDataProvider';

export default function QuickActions() {
  const router = useRouter();
  const { db, toast } = useMyMeetings();
  if (!db) return null;

  const pending = (db.actionItems || []).filter((a) => a.status !== 'completed').length;
  const awaiting = (db.invitations || []).filter((i) => i.status === 'invited').length;

  const items = [
    { label: 'All Meetings', icon: <CalendarCheck size={13} />, onClick: () => router.push('/my-meetings/all'), badge: `${(db.meetings || []).length}` },
    { label: 'Respond to Invitations', icon: <CalendarDays size={13} />, onClick: () => router.push('/my-meetings/all?view=invitations'), badge: awaiting ? `${awaiting}` : '' },
    { label: 'Meeting Rooms', icon: <DoorOpen size={13} />, onClick: () => router.push('/my-meetings/rooms'), badge: '' },
    { label: 'Meeting Minutes', icon: <FileText size={13} />, onClick: () => router.push('/my-meetings/minutes'), badge: `${(db.minutesList || []).length}` },
    { label: 'My Action Items', icon: <ListChecks size={13} />, onClick: () => router.push('/my-meetings/actions'), badge: pending ? `${pending}` : '' },
  ];

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm green">
          <ListChecks size={13} />
        </span>
        <h3>Quick Actions</h3>
      </div>
      <div className="qa">
        {items.map((a) => (
          <button key={a.label} className="qa-grid" onClick={a.onClick} style={{ cursor: 'pointer' }}>
            {a.icon}
            <span>{a.label}</span>
            {a.badge && <em>{a.badge}</em>}
          </button>
        ))}
      </div>
      <div style={{ padding: '4px 12px 10px', fontSize: 9.5, color: 'var(--faint)' }}>
        Meetings are scheduled by your administrator — respond here once invited.
      </div>
      <div style={{ display: 'none' }}>{toast ? '' : ''}</div>
    </div>
  );
}
