'use client';
/* =========================================================================
 * /meetings — the Meetings Dashboard.
 * ======================================================================= */
import React, { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/components/DataProvider';
import type { Meeting } from '@/lib/types';
import PageBanner from '@/components/PageBanner';
import KpiCards from '@/components/dashboard/KpiCards';
import UpcomingMeetings from '@/components/dashboard/UpcomingMeetings';
import QuickActions from '@/components/dashboard/QuickActions';
import RoomsCarousel from '@/components/dashboard/RoomsCarousel';
import MeetingsCalendar from '@/components/dashboard/MeetingsCalendar';
import Insights from '@/components/dashboard/Insights';
import MeetingModal from '@/components/MeetingModal';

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
