import type { Metadata } from 'next';
import './meetings.css';
import { DataProvider } from '@/components/meetings/DataProvider';
import AppShell from '@/components/meetings/AppShell';

export const metadata: Metadata = {
  title: 'Meetings Module',
  description:
    'Meetings module — dashboard, scheduling, room booking, minutes, action items, rooms. Part of the 3Boxes HRMS Collaboration suite.',
};

/**
 * /meetings/* — self-contained prototype module (client-side data model,
 * localStorage persistence). It renders its own shell (sidebar + topbar),
 * exactly matching the approved prototype design, and inherits only the
 * root layout (html/body, fonts, toaster). No login is required to review
 * the prototype; the module is also reachable from the main HRMS sidebar
 * (Collaboration → Meetings).
 */
export default function MeetingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <DataProvider>
      <AppShell>{children}</AppShell>
    </DataProvider>
  );
}
