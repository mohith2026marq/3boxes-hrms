'use client';
/* =========================================================================
 * /meetings — the Meetings Dashboard.
 * ======================================================================= */
import React, { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/components/meetings/DataProvider';
import type { Meeting } from '@/lib/meetings/types';
import PageBanner from '@/components/meetings/PageBanner';
import KpiCards from '@/components/meetings/dashboard/KpiCards';
import UpcomingMeetings from '@/components/meetings/dashboard/UpcomingMeetings';
import QuickActions from '@/components/meetings/dashboard/QuickActions';
import RoomsCarousel from '@/components/meetings/dashboard/RoomsCarousel';
import MeetingsCalendar from '@/components/meetings/dashboard/MeetingsCalendar';
import Insights from '@/components/meetings/dashboard/Insights';
import MeetingModal from '@/components/meetings/MeetingModal';

export default function MeetingsDashboard() {
  const { db } = useApp();
  const router = useRouter();
  const [modalMeeting, setModalMeeting] = useState<Meeting | null>(null);

  if (!db) {
    return (
      <div className="content">
        <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading meetings data…</div>
      </div>
    );
  }

  return (
    <div className="content">
      <PageBanner
        icon={<CalendarPlus size={22} />}
        title="Meetings"
        subtitle="Plan, schedule and manage your meetings effortlessly."
        buttonLabel="Schedule Meeting"
        onButtonClick={() => router.push('/meetings/schedule')}
      />

      <KpiCards db={db} />

      <section className="row-mid">
        <UpcomingMeetings onOpenMeeting={setModalMeeting} />
        <QuickActions />
        <RoomsCarousel />
      </section>

      <section className="row-bottom">
        <MeetingsCalendar onOpenMeeting={setModalMeeting} />
        <Insights />
      </section>

      {modalMeeting && <MeetingModal meeting={modalMeeting} onClose={() => setModalMeeting(null)} />}
    </div>
  );
}
