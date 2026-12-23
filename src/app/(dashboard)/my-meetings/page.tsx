'use client';
/* =========================================================================
 * /my-meetings — the Employee Meetings Dashboard: 4 summary cards, pending
 * invitations, upcoming meetings with RSVP, quick actions, a pending-actions
 * list and the meetings calendar (Day / Week / Month views, meeting days
 * highlighted).
 * ======================================================================= */
import React, { useEffect, useRef, useState } from 'react';
import { CalendarPlus, ListChecks, ChevronRight, ShieldAlert } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Meeting } from '@/lib/meetings/types';
import { isOverdue } from '@/lib/meetings/utils';
import PageBanner from '@/components/meetings/PageBanner';
import KpiCards from '@/components/my-meetings/KpiCards';
import InvitationsPanel from '@/components/my-meetings/InvitationsPanel';
import UpcomingMeetings from '@/components/my-meetings/UpcomingMeetings';
import QuickActions from '@/components/my-meetings/QuickActions';
import MeetingsCalendar from '@/components/my-meetings/MeetingsCalendar';
import MeetingDetailModal from '@/components/my-meetings/MeetingDetailModal';
import { useMyMeetings } from '@/components/my-meetings/MyDataProvider';
import { StatusBadge, PriorityBadge } from '@/components/my-meetings/ui';

/* Denied banner — shown when the MeetingsAccessGuard returned an employee
 * here after they tried to open a Tenant Admin Meetings page by direct URL
 * (?denied=admin). Employee-side only. */
function DeniedBanner() {
  const denied = useSearchParams().get('denied');
  if (denied !== 'admin') return null;
  return (
    <div className="denied-note">
      <ShieldAlert size={14} />
      The Tenant Admin Meetings area is restricted — you were returned to your Meetings.
    </div>
  );
}

/* ─── Email invitation RSVP landing (Meeting Invitations feature) ────────
 * The Accept / Reject buttons in the invitation email link here with
 * ?invite=<meetingId>&action=accept|reject. After the (dashboard) layout
 * has authenticated the session, this applies the response to the
 * signed-in employee's OWN invitation through the regular RSVP endpoint —
 * the server independently verifies that this employee is a participant,
 * so email links never carry credentials and never act on anyone else's
 * invitation. */
function InviteLinkHandler() {
  const params = useSearchParams();
  const router = useRouter();
  const { db, actions, toast } = useMyMeetings();
  const invite = params.get('invite');
  const action = (params.get('action') || '').toLowerCase();
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!invite || !db || handledRef.current === invite + action) return;
    handledRef.current = invite + action;
    const target = db.meetings.find((m) => m.id === invite);
    (async () => {
      if (!target) {
        toast('This invitation is not available for your account.', 'error');
      } else if (action === 'accept' || action === 'reject') {
        try {
          await actions.respondInvitation(invite, action === 'accept' ? 'accepted' : 'declined');
          toast(`Response saved — you ${action === 'accept' ? 'accepted' : 'rejected'} “${target.title}”.`, 'success');
        } catch (e) {
          toast(e instanceof Error ? e.message : 'Could not save your response.', 'error');
        }
      } else {
        toast(`Review “${target.title}” and respond below.`, 'info');
      }
      /* Clean the query string so a refresh never re-applies the response. */
      router.replace('/my-meetings');
    })();
  }, [invite, action, db, actions, toast, router]);

  return null;
}

function PendingActionsCard() {
  const { db, now } = useMyMeetings();
  const router = useRouter();
  if (!db) return null;
  const open = (db.actionItems || []).filter((a) => a.status !== 'completed').slice(0, 5);
  return (
    <div className="card">
      <div className="card-head">
        <span className="tile sm orange">
          <ListChecks size={13} />
        </span>
        <h3>My Action Items</h3>
        <span className="spacer" />
        <button className="link" onClick={() => router.push('/my-meetings/actions')}>
          Manage <ChevronRight size={10} />
        </button>
      </div>
      <div className="my-fill">
        {open.length === 0 && (
          <div className="my-empty">
            <span className="my-empty-ico">
              <ListChecks size={16} />
            </span>
            Nothing pending — great job!
          </div>
        )}
        {open.map((a) => (
          <div className="list-row" key={a.id} style={{ cursor: 'pointer' }} onClick={() => router.push('/my-meetings/actions')}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="meet-title" style={{ fontSize: 11 }}>{a.title}</div>
              <div className="t-sub">Due {a.dueDate}{isOverdue(a.dueDate, a.status) ? ' · overdue' : ''}</div>
            </div>
            <div style={{ display: 'flex', gap: 4, flex: 'none' }}>
              <PriorityBadge p={a.priority} />
              <StatusBadge s={a.status} />
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: 'none' }}>{now.date}</div>
    </div>
  );
}

export default function MyMeetingsDashboard() {
  const { db, loading } = useMyMeetings();
  const [modalMeeting, setModalMeeting] = useState<Meeting | null>(null);

  if (loading && !db) {
    return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading your meetings…</div>;
  }
  if (!db) {
    return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Could not load your meetings. Please refresh the page.</div>;
  }

  return (
    <>
      <React.Suspense fallback={null}>
        <DeniedBanner />
        <InviteLinkHandler />
      </React.Suspense>
      <PageBanner
        icon={<CalendarPlus size={22} />}
        title="My Meetings"
        subtitle="Your invitations, meetings, rooms, minutes and action items — all in one place."
      />

      <KpiCards />

      <section className="row-mid">
        <UpcomingMeetings onOpenMeeting={setModalMeeting} />
        <InvitationsPanel />
        <QuickActions />
      </section>

      <section className="row-bottom">
        <MeetingsCalendar onOpenMeeting={setModalMeeting} />
        <PendingActionsCard />
      </section>

      {modalMeeting && <MeetingDetailModal meeting={modalMeeting} onClose={() => setModalMeeting(null)} />}
    </>
  );
}
