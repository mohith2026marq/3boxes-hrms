'use client';
/* =========================================================================
 * QuickActions — employee-safe shortcuts, one aligned row per action:
 * a small colored icon tile BESIDE its label, with the live count chip on
 * the right. No scheduling action is offered: meetings are scheduled by
 * admins in the full Meetings module; employees respond to invitations and
 * track their own action items. Icons use the module's existing .tile
 * atoms so the colors and pill styling stay identical to the design
 * system; only the row alignment is employee-scoped CSS (my-meetings.css).
 * ======================================================================= */
import React from 'react';
import { useRouter } from 'next/navigation';
import { CalendarCheck, MailCheck, DoorOpen, FileText, ListChecks, Zap } from 'lucide-react';
import { useMyMeetings } from './MyDataProvider';

export default function QuickActions() {
  const router = useRouter();
  const { db } = useMyMeetings();
  if (!db) return null;

  const pending = (db.actionItems || []).filter((a) => a.status !== 'completed').length;
  const awaiting = (db.invitations || []).filter((i) => i.status === 'invited').length;

  const items: {
    label: string;
    icon: React.ReactNode;
    tile: string;
    count?: number;
    onClick: () => void;
  }[] = [
    { label: 'All Meetings', icon: <CalendarCheck size={14} />, tile: 'blue', count: (db.meetings || []).length, onClick: () => router.push('/my-meetings/all') },
    { label: 'Respond to Invitations', icon: <MailCheck size={14} />, tile: 'green', count: awaiting, onClick: () => router.push('/my-meetings/all?view=invitations') },
    { label: 'Meeting Rooms', icon: <DoorOpen size={14} />, tile: 'purple', count: (db.rooms || []).length, onClick: () => router.push('/my-meetings/rooms') },
    { label: 'Meeting Minutes', icon: <FileText size={14} />, tile: 'orange', count: (db.minutesList || []).length, onClick: () => router.push('/my-meetings/minutes') },
    { label: 'My Action Items', icon: <ListChecks size={14} />, tile: 'blue', count: pending, onClick: () => router.push('/my-meetings/actions') },
  ];

  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm green">
          <Zap size={13} />
        </span>
        <h3>Quick Actions</h3>
      </div>
      <div className="my-qa-list">
        {items.map((a) => (
          <button key={a.label} className="my-qa-row" onClick={a.onClick} style={{ cursor: 'pointer' }}>
            <span className={`tile ${a.tile}`}>{a.icon}</span>
            <span className="my-qa-txt">{a.label}</span>
            {typeof a.count === 'number' && <span className="my-qa-cnt">{a.count > 0 ? <b>{a.count}</b> : '0'}</span>}
          </button>
        ))}
      </div>
      <div className="my-qa-note">
        Meetings are scheduled by your administrator — respond here once invited.
      </div>
    </div>
  );
}
