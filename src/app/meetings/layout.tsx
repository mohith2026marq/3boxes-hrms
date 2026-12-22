import type { Metadata } from 'next';
import './meetings.css';
import { DataProvider } from '@/components/meetings/DataProvider';
import AppShell from '@/components/meetings/AppShell';
import MeetingsAccessGuard from '@/components/meetings/MeetingsAccessGuard';

export const metadata: Metadata = {
  title: 'Meetings Module',
  description:
    'Meetings module — dashboard, scheduling, room booking, minutes, action items, rooms. Part of the 3Boxes HRMS Collaboration suite.',
};

/**
 * /meetings/* — the Tenant Admin Meetings module. It renders its own shell
 * (sidebar + topbar), exactly matching the approved prototype design, and
 * inherits only the root layout (html/body, fonts, toaster). The module is
 * reachable from the main HRMS sidebar (Collaboration → Meetings).
 *
 * RBAC: MeetingsAccessGuard keeps employee self-service roles OUT of every
 * admin Meetings page (dashboard, schedule, all, rooms, book-room, minutes,
 * actions) even when opened by direct URL — they are returned to their own
 * /my-meetings module. Signed-in admins/managers and the documented
 * no-login prototype review behaviour are unchanged.
 */
export default function MeetingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <MeetingsAccessGuard>
      <DataProvider>
        <AppShell>{children}</AppShell>
      </DataProvider>
    </MeetingsAccessGuard>
  );
}
