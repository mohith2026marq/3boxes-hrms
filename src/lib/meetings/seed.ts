/* =========================================================================
 * 3Boxes HRMS — Meetings Module · realistic sample data (prototype seed)
 * Dates are generated RELATIVE TO TODAY so KPIs, the calendar and the
 * today-panel stay meaningful whenever the prototype is opened.
 * ======================================================================= */
import type { Database, Employee, Meeting, Room, RoomBooking, Minutes, ActionItem, AttendanceMark } from './types';
import { addDaysISO, todayYMD, uid, toMin, fromMin, nowStamp } from './utils';

const NOW = nowStamp();

/* ------------------------------ employees ------------------------------- */
export const EMPLOYEES: Employee[] = [
  { id: 'ta', name: 'Tenant Admin', role: 'HR Administrator', department: 'Administration', initials: 'TA', hue: 158 },
  { id: 'nv', name: 'Nisha Verma', role: 'Executive Assistant', department: 'Administration', initials: 'NV', hue: 200 },
  { id: 'ps', name: 'Priya Sharma', role: 'Product Manager', department: 'Product', initials: 'PS', hue: 262 },
  { id: 'rm', name: 'Rahul Mehta', role: 'Marketing Lead', department: 'Marketing', initials: 'RM', hue: 222 },
  { id: 'sp', name: 'Sneha Patil', role: 'Customer Success Manager', department: 'Customer Success', initials: 'SP', hue: 28 },
  { id: 'vs', name: 'Vikram Singh', role: 'L&D Manager', department: 'Human Resources', initials: 'VS', hue: 190 },
  { id: 'ar', name: 'Anjali Rao', role: 'HR Executive', department: 'Human Resources', initials: 'AR', hue: 330 },
  { id: 'dk', name: 'Deepak Kumar', role: 'Facilities Lead', department: 'Operations', initials: 'DK', hue: 100 },
  { id: 'an', name: 'Arjun Nair', role: 'Engineering Lead', department: 'Engineering', initials: 'AN', hue: 244 },
  { id: 'kr', name: 'Kavya Reddy', role: 'Finance Analyst', department: 'Finance', initials: 'KR', hue: 12 },
];

/* -------------------------------- rooms --------------------------------- */
export const ROOMS: Room[] = [
  {
    id: 'room-a', name: 'Conference Room A', capacity: 12,
    facilities: ['Projector', 'Wi-Fi', 'Video Conferencing'],
    image: '/rooms/room-a.jpg',
    description: 'Spacious room for team meetings and presentations.',
  },
  {
    id: 'room-b', name: 'Meeting Room B', capacity: 8,
    facilities: ['Whiteboard', 'Wi-Fi'],
    image: '/rooms/room-b.jpg',
    description: 'Ideal for small team discussions.',
  },
  {
    id: 'room-c', name: 'Conference Room C', capacity: 20,
    facilities: ['Projector', 'Video Conferencing', 'Air Conditioning'],
    image: '/rooms/room-c.jpg',
    description: 'Perfect for large meetings and workshops.',
  },
  {
    id: 'room-d', name: 'Meeting Room D', capacity: 6,
    facilities: ['TV Display', 'Air Conditioning'],
    image: '/rooms/room-d.jpg',
    description: 'Compact room for quick meetings.',
  },
];

/* ------------------------------- meetings -------------------------------- */
const T = todayYMD();


function attendance(ids: string[], marks: AttendanceMark[] = []): { employeeId: string; status: AttendanceMark }[] {
  return ids.map((id, i) => ({ employeeId: id, status: marks[i] ?? 'attended' }));
}

interface SeedMeeting {
  id: string;
  title: string;
  dayOffset: number;
  start: string;
  end: string;
  type: Meeting['type'];
  organizer: string;
  participants: string[];
  room?: string | null;
  link?: string | null;
  description: string;
  agenda: string;
  notes?: string;
  status: Meeting['status'];
  department?: string;
  attendanceMarks?: AttendanceMark[];
  attachments?: Meeting['attachments'];
}

const SEED_MEETINGS: SeedMeeting[] = [
  /* ---- today ---- */
  {
    id: 'm-strategy', title: 'Product Strategy Discussion', dayOffset: 0, start: '10:00', end: '11:00',
    type: 'online', organizer: 'ta', participants: ['an', 'ps', 'kr', 'rm'],
    link: 'https://meet.3boxes.com/strategy-101',
    description: 'Align on product direction for the next quarter.', agenda: 'Roadmap priorities; competitive landscape; resourcing.',
    status: 'scheduled', department: 'Product',
  },
  {
    id: 'm-q4br', title: 'Q4 Business Review', dayOffset: 0, start: '11:00', end: '12:00',
    type: 'in-person', organizer: 'ta', participants: ['ps', 'rm', 'sp', 'an', 'kr', 'vs'],
    room: 'room-a',
    description: 'Evaluate the quarter’s performance, discuss key initiatives and plan for the next quarter.',
    agenda: 'Q4 performance; key initiatives; next quarter plan.',
    status: 'completed', department: 'Administration',
    attendanceMarks: ['attended', 'attended', 'missed', 'attended', 'attended', 'attended'],
  },
  /* ---- upcoming (12 scheduled in the future) ---- */
  {
    id: 'm-qbr2', title: 'Q4 Business Review Meeting', dayOffset: 2, start: '10:00', end: '11:00',
    type: 'online', organizer: 'ta', participants: ['ps', 'rm', 'sp', 'an', 'kr', 'vs'],
    link: 'https://meet.3boxes.com/abc123',
    description: 'Discuss the Q4 performance and next quarter goals.', agenda: 'Q4 numbers; goals; ownership.',
    status: 'scheduled', department: 'Administration',
  },
  {
    id: 'm-qbr', title: 'Quarterly Business Review', dayOffset: 1, start: '14:00', end: '15:00',
    type: 'in-person', organizer: 'ta', participants: ['ps', 'kr', 'dk'], room: 'room-a',
    description: 'Quarterly business review with leadership.', agenda: 'Quarter metrics; budget variance.',
    status: 'scheduled', department: 'Finance',
  },
  {
    id: 'm-sync', title: 'Team Sync Meeting', dayOffset: 2, start: '11:00', end: '11:30',
    type: 'online', organizer: 'an', participants: ['ta', 'ps', 'kr'],
    link: 'https://meet.3boxes.com/team-sync',
    description: 'Weekly team sync and blockers review.', agenda: 'Weekly updates; blockers.',
    status: 'scheduled', department: 'Engineering',
  },
  {
    id: 'm-hr', title: 'HR Policy Update', dayOffset: 5, start: '16:00', end: '17:00',
    type: 'in-person', organizer: 'vs', participants: ['ta', 'ar', 'sp'], room: 'room-b',
    description: 'Review and communicate updated HR policies.', agenda: 'Policy changes; rollout plan.',
    status: 'scheduled', department: 'Human Resources',
  },
  {
    id: 'm-roadmap', title: 'Product Roadmap Discussion', dayOffset: 3, start: '10:00', end: '11:00',
    type: 'in-person', organizer: 'ps', participants: ['ta', 'an', 'rm'], room: 'room-c',
    description: 'Walk through the product roadmap for the next two quarters.', agenda: 'Roadmap walkthrough; dependencies.',
    status: 'scheduled', department: 'Product',
  },
  {
    id: 'm-kickoff2', title: 'Mobile App Kickoff', dayOffset: 6, start: '11:00', end: '12:00',
    type: 'hybrid', organizer: 'an', participants: ['ta', 'ps', 'kr'], room: 'room-b',
    link: 'https://meet.3boxes.com/mobile-kickoff',
    description: 'Kickoff for the mobile app initiative.', agenda: 'Scope; timeline; team allocation.',
    status: 'scheduled', department: 'Engineering',
  },
  {
    id: 'm-goals', title: 'Department Goals Review', dayOffset: 7, start: '15:00', end: '16:00',
    type: 'in-person', organizer: 'ta', participants: ['rm', 'sp', 'vs'], room: 'room-c',
    description: 'Review department goals and progress.', agenda: 'Goal progress; corrective actions.',
    status: 'scheduled', department: 'Administration',
  },
  {
    id: 'm-sales', title: 'Sales Pipeline Review', dayOffset: 9, start: '10:00', end: '11:00',
    type: 'online', organizer: 'rm', participants: ['ta', 'sp', 'kr'],
    link: 'https://meet.3boxes.com/sales-42',
    description: 'Review pipeline health and deals at risk.', agenda: 'Pipeline; deals at risk; forecast.',
    status: 'scheduled', department: 'Marketing',
  },
  {
    id: 'm-design', title: 'Design Critique Session', dayOffset: 10, start: '13:00', end: '14:00',
    type: 'in-person', organizer: 'ps', participants: ['ta', 'an'], room: 'room-d',
    description: 'Open critique of new design drafts.', agenda: 'Review drafts; collect feedback.',
    status: 'scheduled', department: 'Product',
  },
  {
    id: 'm-finance', title: 'Finance Budget Planning', dayOffset: 12, start: '09:30', end: '10:30',
    type: 'in-person', organizer: 'kr', participants: ['ta', 'dk'], room: 'room-a',
    description: 'Plan the budget for the next fiscal year.', agenda: 'Budget proposals; headcount plan.',
    status: 'scheduled', department: 'Finance',
  },
  {
    id: 'm-cs', title: 'Customer Success Workshop', dayOffset: 14, start: '11:00', end: '12:30',
    type: 'in-person', organizer: 'sp', participants: ['ta', 'rm', 'ps'], room: 'room-c',
    description: 'Workshop on customer retention playbooks.', agenda: 'Retention playbook; QBR templates.',
    status: 'scheduled', department: 'Customer Success',
  },
  {
    id: 'm-townhall', title: 'All-Hands Town Hall', dayOffset: 18, start: '16:00', end: '17:00',
    type: 'online', organizer: 'ta', participants: ['ps', 'rm', 'sp', 'vs', 'ar', 'dk', 'an', 'kr'],
    link: 'https://meet.3boxes.com/townhall',
    description: 'Company-wide town hall and Q&A.', agenda: 'Company update; Q&A.',
    status: 'scheduled', department: 'Administration',
  },
  /* ---- cancelled ---- */
  {
    id: 'm-vendor', title: 'Vendor Evaluation', dayOffset: 4, start: '12:00', end: '13:00',
    type: 'in-person', organizer: 'dk', participants: ['ta', 'kr'], room: 'room-d',
    description: 'Evaluate office vendor proposals (cancelled — vendor unavailable).', agenda: 'Vendor proposals; pricing.',
    status: 'cancelled', department: 'Operations',
  },
  /* ---- completed (8) ---- */
  {
    id: 'm-roadmap-past', title: 'Product Roadmap Discussion', dayOffset: -8, start: '10:00', end: '11:00',
    type: 'in-person', organizer: 'ps', participants: ['ta', 'an', 'rm'], room: 'room-a',
    description: 'Reviewed the roadmap and prioritized initiatives.', agenda: 'Roadmap priorities.',
    status: 'completed', department: 'Product',
    attendanceMarks: ['attended', 'attended', 'attended'],
  },
  {
    id: 'm-sync-past', title: 'Team Sync', dayOffset: -6, start: '11:00', end: '11:30',
    type: 'online', organizer: 'an', participants: ['ta', 'ps', 'kr'],
    link: 'https://meet.3boxes.com/team-sync',
    description: 'Weekly sync — sprint status and blockers.', agenda: 'Sprint status.',
    status: 'completed', department: 'Engineering',
    attendanceMarks: ['attended', 'missed', 'attended'],
  },
  {
    id: 'm-kickoff', title: 'Project Kickoff', dayOffset: -5, start: '11:00', end: '12:00',
    type: 'in-person', organizer: 'ta', participants: ['an', 'ps', 'rm', 'kr'], room: 'room-b',
    description: 'Kickoff for the internal tools project.', agenda: 'Scope; roles; timeline.',
    status: 'completed', department: 'Engineering',
    attendanceMarks: ['attended', 'attended', 'attended', 'missed'],
  },
  {
    id: 'm-hr-past', title: 'HR Policy Update', dayOffset: -4, start: '16:00', end: '17:00',
    type: 'in-person', organizer: 'vs', participants: ['ta', 'ar', 'sp'], room: 'room-b',
    description: 'Communicated the updated leave policy.', agenda: 'Leave policy; FAQ.',
    status: 'completed', department: 'Human Resources',
    attendanceMarks: ['attended', 'attended', 'attended'],
  },
  {
    id: 'm-goals-past', title: 'Department Goals Review', dayOffset: -2, start: '15:00', end: '16:00',
    type: 'in-person', organizer: 'ta', participants: ['rm', 'sp', 'kr'], room: 'room-c',
    description: 'Reviewed quarterly department goals.', agenda: 'Goals progress.',
    status: 'completed', department: 'Administration',
    attendanceMarks: ['attended', 'missed', 'attended'],
  },
  {
    id: 'm-metrics', title: 'Monthly Metrics Review', dayOffset: -3, start: '09:30', end: '10:30',
    type: 'in-person', organizer: 'kr', participants: ['ta', 'ps', 'rm', 'vs'], room: 'room-a',
    description: 'Reviewed monthly KPIs across departments.', agenda: 'KPIs; anomalies.',
    status: 'completed', department: 'Finance',
    attendanceMarks: ['attended', 'attended', 'missed', 'attended'],
  },
  {
    id: 'm-retro', title: 'Sprint Retrospective', dayOffset: -1, start: '15:00', end: '16:00',
    type: 'online', organizer: 'an', participants: ['ta', 'ps', 'kr'],
    link: 'https://meet.3boxes.com/retro',
    description: 'Retrospective for the last sprint.', agenda: 'What went well; improvements.',
    status: 'completed', department: 'Engineering',
    attendanceMarks: ['attended', 'attended', 'attended'],
  },
  {
    id: 'm-hiring', title: 'Hiring Panel Calibration', dayOffset: -7, start: '14:00', end: '15:00',
    type: 'in-person', organizer: 'vs', participants: ['ta', 'ar', 'an'], room: 'room-c',
    description: 'Calibrated interview scorecards for engineering roles.', agenda: 'Scorecards; rubric.',
    status: 'completed', department: 'Human Resources',
    attendanceMarks: ['attended', 'attended', 'missed'],
  },
];

export function seedMeetings(): Meeting[] {
  return SEED_MEETINGS.map((s) => ({
    id: s.id,
    title: s.title,
    description: s.description,
    agenda: s.agenda,
    notes: s.notes ?? '',
    date: addDaysISO(T, s.dayOffset),
    startTime: s.start,
    endTime: s.end,
    type: s.type,
    organizerId: s.organizer,
    participantIds: s.participants,
    department: s.department ?? 'Administration',
    roomId: s.room ?? null,
    meetingLink: s.link ?? null,
    attachments: s.attachments ?? [],
    status: s.status,
    attendance: attendance(s.participants, s.attendanceMarks ?? []),
    createdAt: NOW,
    updatedAt: NOW,
  }));
}

/* ------------------------------- bookings -------------------------------- */
const SEED_BOOKINGS: { id: string; roomId: string; dayOffset: number; start: string; end: string; purpose: string; by: string; meetingId?: string | null }[] = [
  { id: 'bk-1', roomId: 'room-a', dayOffset: 0, start: '11:00', end: '12:00', purpose: 'Q4 Business Review', by: 'ta', meetingId: 'm-q4br' },
  { id: 'bk-2', roomId: 'room-a', dayOffset: 1, start: '14:00', end: '15:00', purpose: 'Quarterly Business Review', by: 'ta', meetingId: 'm-qbr' },
  { id: 'bk-3', roomId: 'room-c', dayOffset: 3, start: '10:00', end: '11:00', purpose: 'Product Roadmap Discussion', by: 'ps', meetingId: 'm-roadmap' },
  { id: 'bk-4', roomId: 'room-b', dayOffset: 5, start: '16:00', end: '17:00', purpose: 'HR Policy Update', by: 'vs', meetingId: 'm-hr' },
  { id: 'bk-5', roomId: 'room-d', dayOffset: 2, start: '10:00', end: '12:00', purpose: 'Client Presentation', by: 'rm' },
  { id: 'bk-6', roomId: 'room-a', dayOffset: -8, start: '10:00', end: '11:00', purpose: 'Product Roadmap Discussion', by: 'ps', meetingId: 'm-roadmap-past' },
  { id: 'bk-7', roomId: 'room-b', dayOffset: -5, start: '11:00', end: '12:00', purpose: 'Project Kickoff', by: 'ta', meetingId: 'm-kickoff' },
  { id: 'bk-8', roomId: 'room-a', dayOffset: 12, start: '09:30', end: '10:30', purpose: 'Finance Budget Planning', by: 'kr', meetingId: 'm-finance' },
];

export function seedBookings(): RoomBooking[] {
  return SEED_BOOKINGS.map((b) => ({
    id: b.id, roomId: b.roomId, date: addDaysISO(T, b.dayOffset), startTime: b.start, endTime: b.end,
    purpose: b.purpose, bookedById: b.by, sendInvite: true, meetingId: b.meetingId ?? null, createdAt: NOW,
  }));
}

/* ------------------------------- minutes ---------------------------------- */
export function seedMinutes(): Minutes[] {
  const mk = (id: string, meetingId: string, summary: string, keyPoints: string[], decisions: string[], attachments: Minutes['attachments']): Minutes => ({
    id, meetingId, summary, keyPoints, decisions, attachments, createdAt: NOW, updatedAt: NOW,
  });
  return [
    mk('min-1', 'm-q4br',
      'The Q4 Business Review meeting was conducted to evaluate the quarter’s performance, discuss key initiatives, and plan for the next quarter.',
      ['Quarterly performance exceeded targets by 12%', 'New product launch planned for the next quarter', 'Focus on customer retention and market expansion'],
      ['Proceed with the Q1 product launch as planned', 'Allocate additional resources for the customer success team'],
      [
        { name: 'Q4_Report.pdf', size: '2.4 MB', kind: 'pdf' },
        { name: 'Meeting_Presentation.pptx', size: '3.1 MB', kind: 'pptx' },
      ]),
    mk('min-2', 'm-roadmap-past',
      'The product roadmap discussion aligned leadership on priorities for the next two quarters.',
      ['Roadmap themes agreed for H1', 'Two initiatives de-scoped to free capacity', 'Dependency on the billing revamp called out'],
      ['Freeze scope for the H1 release train', 'Revisit de-scoped items in the next planning cycle'],
      [{ name: 'Roadmap_H1.pdf', size: '1.8 MB', kind: 'pdf' }]),
    mk('min-3', 'm-sync-past',
      'Weekly team sync covering sprint status and current blockers.',
      ['Sprint burn-down on track', 'Two integration blockers escalated', 'QA environment instability discussed'],
      ['Assign a rotation for QA env maintenance', 'Escalate vendor API slowness to the account team'],
      []),
    mk('min-4', 'm-kickoff',
      'Kickoff session for the internal tools project — scope, roles and timeline agreed.',
      ['Scope walked through and accepted', 'Roles and RACI assigned', 'Timeline of 10 weeks with 2 checkpoints'],
      ['Project board to be created by Friday', 'Checkpoint reviews every fortnight'],
      [{ name: 'Project_Charter.docx', size: '0.9 MB', kind: 'docx' }]),
    mk('min-5', 'm-hr-past',
      'HR policy update session covering the revised leave and hybrid-work policy.',
      ['Leave encashment rules clarified', 'Hybrid attendance expectations updated', 'Q&A on the new policy portal'],
      ['Publish the policy on the KB by Monday', 'Mandatory acknowledgment task for all employees'],
      [{ name: 'HR_Policy_v3.pdf', size: '1.2 MB', kind: 'pdf' }]),
    mk('min-6', 'm-goals-past',
      'Department goals review — progress against quarterly OKRs.',
      ['Marketing pipeline ahead of plan', 'Customer success CSAT stable at 92%', 'Two at-risk goals flagged'],
      ['Re-baseline the two at-risk goals', 'Weekly check-in on the flagged goals'],
      []),
  ];
}

/* ----------------------------- action items ------------------------------- */
const SEED_ACTIONS: { id: string; title: string; meetingId: string | null; assignedToId: string; department: string; dayOffset: number; priority: ActionItem['priority']; status: ActionItem['status'] }[] = [
  { id: 'ai-1', title: 'Prepare Q4 business review report', meetingId: 'm-q4br', assignedToId: 'ps', department: 'Product', dayOffset: 2, priority: 'high', status: 'pending' },
  { id: 'ai-2', title: 'Share market analysis report', meetingId: 'm-roadmap-past', assignedToId: 'rm', department: 'Marketing', dayOffset: 8, priority: 'medium', status: 'in-progress' },
  { id: 'ai-3', title: 'Plan customer outreach campaign', meetingId: 'm-q4br', assignedToId: 'sp', department: 'Customer Success', dayOffset: 12, priority: 'high', status: 'pending' },
  { id: 'ai-4', title: 'Finalize training program', meetingId: 'm-sync-past', assignedToId: 'vs', department: 'Human Resources', dayOffset: 15, priority: 'medium', status: 'in-progress' },
  { id: 'ai-5', title: 'Update company policy document', meetingId: 'm-hr-past', assignedToId: 'ar', department: 'Human Resources', dayOffset: 18, priority: 'low', status: 'completed' },
  { id: 'ai-6', title: 'Arrange venue for annual meet', meetingId: 'm-goals-past', assignedToId: 'dk', department: 'Operations', dayOffset: 20, priority: 'medium', status: 'pending' },
  { id: 'ai-7', title: 'Prepare budget forecast for Q1', meetingId: 'm-finance', assignedToId: 'kr', department: 'Finance', dayOffset: -2, priority: 'medium', status: 'pending' },
  { id: 'ai-8', title: 'Fix onboarding portal bugs', meetingId: 'm-kickoff', assignedToId: 'an', department: 'Engineering', dayOffset: -1, priority: 'high', status: 'in-progress' },
  { id: 'ai-9', title: 'Draft customer retention plan', meetingId: 'm-q4br', assignedToId: 'sp', department: 'Customer Success', dayOffset: -3, priority: 'high', status: 'completed' },
  { id: 'ai-10', title: 'Compile sprint metrics report', meetingId: 'm-retro', assignedToId: 'an', department: 'Engineering', dayOffset: -1, priority: 'low', status: 'completed' },
  { id: 'ai-11', title: 'Review vendor contracts', meetingId: 'm-vendor', assignedToId: 'kr', department: 'Finance', dayOffset: 5, priority: 'low', status: 'pending' },
  { id: 'ai-12', title: 'Prepare marketing campaign brief', meetingId: 'm-roadmap-past', assignedToId: 'rm', department: 'Marketing', dayOffset: 10, priority: 'low', status: 'in-progress' },
];

export function seedActionItems(): ActionItem[] {
  return SEED_ACTIONS.map((a) => ({
    id: a.id, title: a.title, meetingId: a.meetingId, assignedToId: a.assignedToId, department: a.department,
    dueDate: addDaysISO(T, a.dayOffset), priority: a.priority, status: a.status, description: '',
    createdAt: NOW, updatedAt: NOW,
  }));
}

/* ------------------------------ full seed --------------------------------- */
export function buildSeedDatabase(): Database {
  return {
    version: 1,
    currentUserId: 'ta',
    employees: EMPLOYEES,
    rooms: ROOMS,
    meetings: seedMeetings(),
    bookings: seedBookings(),
    minutesList: seedMinutes(),
    actionItems: seedActionItems(),
  };
}

/* Seed record ids — everything with one of these ids is PROTOTYPE sample
 * data. Used by DataProvider's one-time local→server migration to migrate
 * ONLY records the user actually created (whose ids never collide with
 * this fixed set) and never duplicate the sample dataset into the real
 * tenant database. */
export const SEED_MEETING_IDS = new Set(SEED_MEETINGS.map((s) => s.id));
export const SEED_BOOKING_IDS = new Set(SEED_BOOKINGS.map((b) => b.id));
export const SEED_MINUTE_IDS = new Set(['min-1', 'min-2', 'min-3', 'min-4', 'min-5', 'min-6']);
export const SEED_ACTION_IDS = new Set(SEED_ACTIONS.map((a) => a.id));

