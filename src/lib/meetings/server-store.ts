/* =========================================================================
 * 3Boxes HRMS — Meetings Module · server-backed store (API client)
 * -------------------------------------------------------------------------
 * Same method surface as the localStorage prototype store, but every call
 * goes to /api/meetings/* (the consolidated route) with the HRMS session
 * token. Validation, conflict detection and persistence live on the server
 * against the existing tenant database. Errors surface as ConflictError with
 * the server's message so the DataProvider can toast them exactly like the
 * local prototype does.
 * ======================================================================= */
import type {
  Database,
  Meeting,
  MeetingInput,
  Room,
  RoomInput,
  RoomBooking,
  BookingInput,
  Minutes,
  MinutesInput,
  ActionItem,
  ActionItemInput,
  Attachment,
} from './types';
import { ConflictError } from './types';
import { getAuthHeaders, getToken } from '@/lib/token-storage';

const BASE = '/api/meetings';

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, {
    ...init,
    headers: { ...getAuthHeaders(), ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let message = `Request failed (HTTP ${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ConflictError(message);
  }
  return (await res.json()) as T;
}

/** POST / PATCH / DELETE helper with a JSON body. */
async function send<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  return api<T>(path, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

export class ServerMeetingsStore {
  /** Full snapshot — the same Database shape every screen already renders.
   * `scope` is the admin company-switcher query (companyId=…) from the
   * company context store, applied server-side exactly like the main HRMS. */
  async fetchState(scope = ''): Promise<Database> {
    const data = await api<Database>(scope ? `state?${scope}` : 'state');
    return { ...data, version: 1 };
  }

  async createMeeting(input: MeetingInput): Promise<Meeting> {
    const { meeting } = await send<{ meeting: Meeting }>('meetings', 'POST', input);
    return meeting;
  }

  async updateMeeting(id: string, input: MeetingInput): Promise<Meeting> {
    const { meeting } = await send<{ meeting: Meeting }>(`meetings/${id}`, 'PATCH', input);
    return meeting;
  }

  async setMeetingStatus(id: string, status: Meeting['status']): Promise<void> {
    await send(`meetings/${id}/status`, 'POST', { status });
  }

  async setAttendance(meetingId: string, employeeId: string, mark: 'attended' | 'missed'): Promise<void> {
    await send(`meetings/${meetingId}/attendance`, 'POST', { employeeId, mark });
  }

  /** Admin retry of failed invitation emails / cooldown-guarded reminders
   * to non-responders (Meeting Invitations feature). Server enforces the
   * admin/manager role; returns the fresh invitation rows + summary. */
  async resendInvitations(
    meetingId: string,
    mode: 'resend' | 'reminder',
    employeeId?: string,
  ): Promise<{ summary: { attempted: number; sent: number; failed: number; pending: number; skipped: number }; invitations: unknown[] }> {
    return send('invitations/resend', 'POST', { meetingId, mode, ...(employeeId ? { employeeId } : {}) });
  }

  async deleteMeeting(id: string): Promise<void> {
    await send(`meetings/${id}`, 'DELETE');
  }

  async createBooking(input: BookingInput): Promise<RoomBooking> {
    const { booking } = await send<{ booking: RoomBooking }>('bookings', 'POST', input);
    return booking;
  }

  /* ── Meeting room management (admins) — same validation on the server ── */
  async createRoom(input: RoomInput): Promise<Room> {
    const { room } = await send<{ room: Room }>('rooms', 'POST', input);
    return room;
  }

  async updateRoom(id: string, input: Partial<RoomInput>): Promise<Room> {
    const { room } = await send<{ room: Room }>(`rooms/${id}`, 'PATCH', input);
    return room;
  }

  /** DELETE → { removed: 'deleted' | 'retired' } — the server blocks rooms
   * with upcoming reservations (409) and retires rooms that have history. */
  async deleteRoom(id: string): Promise<'deleted' | 'retired'> {
    const { removed } = await send<{ removed: 'deleted' | 'retired' }>(`rooms/${id}`, 'DELETE');
    return removed;
  }

  async updateBooking(id: string, input: BookingInput): Promise<RoomBooking> {
    const { booking } = await send<{ booking: RoomBooking }>(`bookings/${id}`, 'PATCH', input);
    return booking;
  }

  async cancelBooking(id: string): Promise<void> {
    await send(`bookings/${id}`, 'DELETE');
  }

  async createMinutes(input: MinutesInput): Promise<Minutes> {
    const { minutes } = await send<{ minutes: Minutes }>('minutes', 'POST', input);
    return minutes;
  }

  async updateMinutes(id: string, input: MinutesInput): Promise<Minutes> {
    const { minutes } = await send<{ minutes: Minutes }>(`minutes/${id}`, 'PATCH', input);
    return minutes;
  }

  async deleteMinutes(id: string): Promise<void> {
    await send(`minutes/${id}`, 'DELETE');
  }

  async createActionItem(input: ActionItemInput): Promise<ActionItem> {
    const { actionItem } = await send<{ actionItem: ActionItem }>('action-items', 'POST', input);
    return actionItem;
  }

  async updateActionItem(id: string, input: ActionItemInput): Promise<ActionItem> {
    const { actionItem } = await send<{ actionItem: ActionItem }>(`action-items/${id}`, 'PATCH', input);
    return actionItem;
  }

  async setActionStatus(id: string, status: ActionItem['status']): Promise<void> {
    await send(`action-items/${id}/status`, 'POST', { status });
  }

  async deleteActionItem(id: string): Promise<void> {
    await send(`action-items/${id}`, 'DELETE');
  }

  /**
   * Upload a real file through multipart form-data with progress events
   * (XMLHttpRequest gives us upload progress; fetch does not).
   */
  uploadAttachment(
    file: File,
    ctx: { meetingId?: string; minutesId?: string },
    onProgress?: (pct: number) => void
  ): Promise<Attachment> {
    return new Promise<Attachment>((resolve, reject) => {
      const form = new FormData();
      form.append('file', file);
      if (ctx.meetingId) form.append('meetingId', ctx.meetingId);
      if (ctx.minutesId) form.append('minutesId', ctx.minutesId);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${BASE}/attachments`);
      const token = getToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) onProgress(Math.round((ev.loaded / ev.total) * 95));
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && data.attachment) {
            if (onProgress) onProgress(100);
            resolve(data.attachment as Attachment);
          } else {
            reject(new ConflictError(data.error || `Upload failed (HTTP ${xhr.status}).`));
          }
        } catch {
          reject(new ConflictError(`Upload failed (HTTP ${xhr.status}).`));
        }
      };
      xhr.onerror = () => reject(new ConflictError('Upload failed — network error.'));
      xhr.send(form);
    });
  }

  async deleteAttachmentFile(att: Attachment): Promise<void> {
    if (att.id) await send(`attachments/${att.id}`, 'DELETE');
  }

  async getAttachmentBlob(att: Attachment): Promise<Blob> {
    if (att.url) {
      const res = await fetch(att.url, { credentials: 'include' });
      if (!res.ok) throw new ConflictError(`Could not download “${att.name}” (${res.status}).`);
      return res.blob();
    }
    throw new ConflictError(`“${att.name}” has no stored file.`);
  }
}

export const serverStore = new ServerMeetingsStore();
