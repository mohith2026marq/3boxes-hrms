import type { Metadata } from 'next';
import '../../meetings/meetings.css';
import MyDataProvider from '@/components/my-meetings/MyDataProvider';
import Toasts from '@/components/my-meetings/Toasts';

export const metadata: Metadata = {
  title: 'My Meetings',
  description:
    'Employee meetings — your invitations, meetings, rooms, minutes and action items. Participant-scoped view of the 3Boxes HRMS Meetings module.',
};

/**
 * /my-meetings/* — the Employee-Side Meetings module. It renders inside the
 * standard HRMS dashboard shell (employee sidebar + header from the
 * (dashboard) layout) and borrows the Meetings module's scoped design system
 * (.meetings-root) so it looks and feels exactly like the admin module.
 * Data comes exclusively from /api/meetings/my/* (employee-scoped, RBAC
 * enforced server-side).
 */
export default function MyMeetingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <MyDataProvider>
      <div className="meetings-root">
        <div className="content">{children}</div>
      </div>
      <Toasts />
    </MyDataProvider>
  );
}
