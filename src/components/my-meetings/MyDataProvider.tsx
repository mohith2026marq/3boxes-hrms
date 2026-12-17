'use client';
/* =========================================================================
 * MyDataProvider — the Employee-Side Meetings data context.
 * -------------------------------------------------------------------------
 * Bridges /api/meetings/my/state into React. Every screen under
 * /my-meetings reads this ONE scoped snapshot, so a change anywhere (a
 * colleague accepting, an admin rescheduling) is reflected everywhere after
 * the post-mutation refresh or when the tab regains focus.
 *
 * Only employee-safe actions exist here:
 *   • respondInvitation  — RSVP to my own invitation
 *   • setMyActionStatus  — pending / in-progress / completed on MY items
 *   • addProgressNote    — append a progress note to MY item
 *   • getAttachmentBlob  — download an attachment of a meeting I attend
 * All writes go through /api/meetings/my/* endpoints, which enforce
 * per-record ownership server-side (RBAC is NOT just UI hiding).
 * ======================================================================= */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getAuthHeaders } from '@/lib/token-storage';
import { browserNow, shiftNow, type NowParts } from '@/lib/meetings/status';
import type { Meeting, Room, RoomBooking, Minutes, ActionItem, ActionStatus, Employee, Attachment } from '@/lib/meetings/types';

/* ── Employee-side data shapes (superset of the shared model) ─────────── */

export interface ProgressNote {
  note: string;
  at: string;
  byId?: string;
}

export interface MyActionItem extends ActionItem {
  progressNotes: ProgressNote[];
}

export type RsvpStatus = 'invited' | 'accepted' | 'declined' | 'tentative';

export interface Invitation {
  id: string;
  meetingId: string;
  employeeId: string;
  status: RsvpStatus;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MyState {
  version: number;
  currentUserId: string;
  role?: string;
  serverNow?: NowParts & { tz?: string };
  rooms: Room[];
  allRooms?: Room[];
  meetings: Meeting[];
  bookings: RoomBooking[];
  minutesList: Minutes[];
  actionItems: MyActionItem[];
  invitations: Invitation[];
  employees: Employee[];
}

export interface Toast {
  id: number;
  text: string;
  kind: 'success' | 'error' | 'info';
}

interface Ctx {
  db: MyState | null;
  loading: boolean;
  role: string | null;
  now: NowParts;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  dismissToast: (id: number) => void;
  refresh: () => Promise<void>;
  actions: {
    respondInvitation: (meetingId: string, status: RsvpStatus) => Promise<Invitation | undefined>;
    setMyActionStatus: (id: string, status: ActionStatus) => Promise<MyActionItem | undefined>;
    addProgressNote: (id: string, note: string) => Promise<MyActionItem | undefined>;
    getAttachmentBlob: (att: Attachment) => Promise<Blob>;
  };
}

const DataContext = createContext<Ctx | null>(null);

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/meetings/my/${path}`, {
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
    throw new Error(message);
  }
  return (await res.json()) as T;
}

function send<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

export function MyDataProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<MyState | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [serverNow, setServerNow] = useState<NowParts | null>(null);
  const [tick, setTick] = useState(0);
  const anchorRef = useRef<{ fetchedAt: number; parts: NowParts } | null>(null);
  const refreshingRef = useRef(false);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3400);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const refresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      const next = await api<MyState>('state');
      setDb(next);
      if (next.serverNow) {
        anchorRef.current = { fetchedAt: Date.now(), parts: next.serverNow };
        setServerNow(next.serverNow);
      }
      if (next.role) setRole(next.role);
    } catch {
      /* transient network error — keep the last snapshot on screen */
    } finally {
      refreshingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  /* Refetch when the tab regains focus — an admin may have rescheduled or
   * cancelled a meeting while this tab was in the background. */
  useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  /* Company clock: anchored to the server clock and advanced locally every
   * 30 seconds so meeting phases transition live without a page refresh. */
  useEffect(() => {
    const t = window.setInterval(() => setTick((v) => v + 1), 30000);
    return () => window.clearInterval(t);
  }, []);

  const now: NowParts = useMemo(() => {
    void tick;
    void serverNow;
    const anchor = anchorRef.current;
    if (anchor) return shiftNow(anchor.parts, Date.now() - anchor.fetchedAt);
    return browserNow();
  }, [tick, serverNow]);

  /* ------------------------------- actions ------------------------------- */

  const wrap = useCallback(
    async <T,>(fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> => {
      try {
        const out = await fn();
        if (okMsg) toast(okMsg, 'success');
        await refresh(); // keep every my-meetings screen in sync
        return out;
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Something went wrong', 'error');
        return undefined;
      }
    },
    [toast, refresh]
  );

  const actions = useMemo<Ctx['actions']>(() => {
    return {
      respondInvitation: (meetingId, status) =>
        wrap(async () => {
          const res = await send<{ invitation: Invitation }>('invitations', { meetingId, status });
          return res.invitation;
        }, `Response saved — ${status === 'accepted' ? 'you accepted this meeting' : status === 'declined' ? 'you declined this meeting' : status === 'tentative' ? 'marked as tentative' : 'response reset'}`),

      setMyActionStatus: (id, status) =>
        wrap(async () => {
          const res = await send<{ actionItem: MyActionItem }>(`action-items/${id}/status`, { status });
          return res.actionItem;
        }, 'Status updated'),

      addProgressNote: (id, note) =>
        wrap(async () => {
          const res = await send<{ actionItem: MyActionItem }>(`action-items/${id}/note`, { note });
          return res.actionItem;
        }, 'Progress note added'),

      getAttachmentBlob: async (att) => {
        const res = await fetch(att.url || `/api/meetings/attachments/${att.id}`, { headers: getAuthHeaders() });
        if (!res.ok) throw new Error('Could not download the attachment.');
        return await res.blob();
      },
    };
  }, [wrap]);

  return (
    <DataContext.Provider value={{ db, loading, role, now, toasts, toast, dismissToast, refresh, actions }}>
      {children}
    </DataContext.Provider>
  );
}

export function useMyMeetings(): Ctx {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useMyMeetings must be used inside MyDataProvider');
  return ctx;
}

export default MyDataProvider;
