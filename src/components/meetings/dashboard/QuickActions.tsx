'use client';
/* =========================================================================
 * QuickActions — 4 functional shortcuts.
 * ======================================================================= */
import React from 'react';
import { useRouter } from 'next/navigation';
import { CalendarPlus, DoorOpen, FileText, CheckCircle2, Zap } from 'lucide-react';

export default function QuickActions() {
  const router = useRouter();
  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm purple">
          <Zap size={13} />
        </span>
        <h3>Quick Actions</h3>
      </div>
      <div className="qa-grid">
        <button className="qa p" onClick={() => router.push('/meetings/schedule')}>
          <span className="tile">
            <CalendarPlus size={16} />
          </span>
          <span>
            Schedule<br />Meeting
          </span>
        </button>
        <button className="qa g" onClick={() => router.push('/meetings/book-room')}>
          <span className="tile">
            <DoorOpen size={16} />
          </span>
          <span>
            Book Meeting<br />Room
          </span>
        </button>
        <button className="qa o" onClick={() => router.push('/meetings/minutes')}>
          <span className="tile">
            <FileText size={16} />
          </span>
          <span>
            View Meeting<br />Minutes
          </span>
        </button>
        <button className="qa b" onClick={() => router.push('/meetings/actions')}>
          <span className="tile">
            <CheckCircle2 size={16} />
          </span>
          <span>
            Track Action<br />Items
          </span>
        </button>
      </div>
    </div>
  );
}
