import type { Metadata } from 'next';
import '../../meetings/meetings.css';
import './my-meetings.css';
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
 *
 * The extra `my-meetings-root` wrapper class scopes the employee-only
 * refinements in my-meetings.css (balanced dashboard rows, quick-action rows,
 * uniform room grid, minutes form) so they can never touch the Admin
 * Meetings module, which keeps using the untouched shared design system.
 */
export default function MyMeetingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <MyDataProvider>
      <div className="meetings-root my-meetings-root">
        <div className="content">{children}</div>
      </div>
      <Toasts />
    </MyDataProvider>
  );
}
