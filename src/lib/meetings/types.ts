/* =========================================================================
 * 3Boxes HRMS — Meetings Module · Shared Data Model
 * -------------------------------------------------------------------------
 * One typed data model shared by every screen (dashboard, calendar, KPIs,
 * rooms, minutes, action items). The store in `store.ts` persists this
 * shape to localStorage; a real backend later only has to serve the same
 * shape through the DataService interface.
 * ======================================================================= */

export type ID = string;

export type MeetingType = 'online' | 'in-person' | 'hybrid';
export type MeetingStatus = 'scheduled' | 'completed' | 'cancelled';
export type AttendanceMark = 'attended' | 'missed' | 'pending';
export type Priority = 'high' | 'medium' | 'low';
export type ActionStatus = 'pending' | 'in-progress' | 'completed';
export type AttachmentKind = 'pdf' | 'pptx' | 'docx' | 'xlsx' | 'image' | 'other';

export interface Employee {
  id: ID;
  name: string;
  role: string;
  department: string;
  initials: string;
  hue: number; // avatar gradient base
  /** Official email (server mode) — used by the admin's attendee
   * response tracking list (Meeting Invitations feature). */
  email?: string;
}

export interface Attachment {
  id?: ID;             // storage id once persisted (real uploaded file)
  name: string;
  size: string;        // human-readable size, e.g. "1.2 MB"
  sizeBytes?: number;  // exact byte length
  kind: AttachmentKind;
  mime?: string;      // e.g. "application/pdf"
  url?: string;       // download endpoint (server-stored files)
  stored?: boolean;    // true once the file content is actually persisted
}

/* Attachments produced by the prototype seed only carry display metadata —
 * they have no stored file content (no id/url). */

export interface AttendanceRecord {
  employeeId: ID;
  status: AttendanceMark;
}

export interface Meeting {
  id: ID;
  title: string;
  description: string;
  agenda: string;
  notes: string;
  date: string;        // YYYY-MM-DD
  startTime: string;    // HH:MM 24h
  endTime: string;      // HH:MM 24h
  type: MeetingType;
  organizerId: ID;
  participantIds: ID[];
  department: string;
  roomId: ID | null;         // for in-person / hybrid
  meetingLink: string | null; // for online / hybrid
  attachments: Attachment[];
  status: MeetingStatus;
  attendance: AttendanceRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface Room {
  id: ID;
  name: string;
  capacity: number;
  facilities: string[];
  image: string;
  description: string;
  location?: string | null;
  /** Present on server-mode snapshots; retired rooms carry false. */
  isActive?: boolean;
}

/** Payload for creating / editing a meeting room (management UI). */
export interface RoomInput {
  name: string;
  capacity: number;
  facilities: string[];
  /** data-URL of the uploaded picture; '' resets to the default image. */
  image: string;
  description: string;
  location: string | null;
  isActive?: boolean;
}

export interface RoomBooking {
  id: ID;
  roomId: ID;
  date: string;
  startTime: string;
  endTime: string;
  purpose: string;
  bookedById: ID;
  sendInvite: boolean;
  meetingId: ID | null; // link when a meeting generated the reservation
  createdAt: string;
}

export interface Minutes {
  id: ID;
  meetingId: ID;
  /* Employee-Side Meeting Minutes: the submitting employee. null/absent =
   * the official/admin-authored record. Multiple employees can each have
   * their own independent submission for the same meeting. */
  employeeId?: ID | null;
  employeeName?: string | null;
  summary: string;
  keyPoints: string[];
  decisions: string[];
  /** Action items captured inside a submission (employee-side). */
  actionItems?: string[];
  attachments: Attachment[];
  createdAt: string;
  updatedAt: string;
}

export interface ActionItem {
  id: ID;
  title: string;
  meetingId: ID | null;
  assignedToId: ID;
  department: string;
  dueDate: string; // YYYY-MM-DD
  priority: Priority;
  status: ActionStatus;
  description: string;
  createdAt: string;
  updatedAt: string;
}

/* ─── Meeting invitations (Employee-Side Meetings + Meeting Invitations) ─
 * Per (meeting, employee) RSVP record. The email-delivery fields are
 * optional: older rows / virtual rows surface with their defaults. */
export type RsvpStatus = 'invited' | 'accepted' | 'declined' | 'tentative';
export type EmailDeliveryStatus = 'pending' | 'sent' | 'failed';

export interface InvitationRow {
  id: ID;
  meetingId: ID;
  employeeId: ID;
  status: RsvpStatus;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
  emailStatus?: EmailDeliveryStatus;
  emailSentAt?: string | null;
  lastEmailAttemptAt?: string | null;
  emailError?: string | null;
  reminderSentAt?: string | null;
}

export interface Database {
  version: number;
  currentUserId: ID;
  employees: Employee[];
  rooms: Room[];
  /** Full managed room set (active + retired) — server mode. */
  allRooms?: Room[];
  meetings: Meeting[];
  bookings: RoomBooking[];
  minutesList: Minutes[];
  actionItems: ActionItem[];
  /** Invitation RSVP + email-delivery rows (server-mode snapshot). */
  invitations?: InvitationRow[];
}

/* ------------------------- input shapes for CRUD ------------------------ */

export interface MeetingInput {
  title: string;
  description: string;
  agenda: string;
  notes: string;
  date: string;
  startTime: string;
  endTime: string;
  type: MeetingType;
  organizerId: ID;
  participantIds: ID[];
  department: string;
  roomId: ID | null;
  meetingLink: string | null;
  attachments: Attachment[];
}

export interface BookingInput {
  roomId: ID;
  date: string;
  startTime: string;
  endTime: string;
  purpose: string;
  sendInvite: boolean;
  bookedById: ID;
}

export interface ActionItemInput {
  title: string;
  meetingId: ID | null;
  assignedToId: ID;
  department: string;
  dueDate: string;
  priority: Priority;
  status: ActionStatus;
  description: string;
}

export interface MinutesInput {
  meetingId: ID;
  summary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems?: string[];
  attachments: Attachment[];
}

/* ------------------------------ error type ------------------------------ */

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}
