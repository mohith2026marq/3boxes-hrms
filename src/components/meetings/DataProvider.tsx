'use client';
/* =========================================================================
 * DataProvider — bridges the data layer into React. Every screen reads the
 * SAME db snapshot, so a change made anywhere (schedule, book, minutes,
 * actions) is reflected everywhere immediately.
 *
 * Two interchangeable backends behind one identical action surface:
 *   • server mode  — user is signed in to the HRMS: every read/write goes
 *     through /api/meetings (Prisma + the existing tenant database). The
 *     snapshot is refreshed after each mutation and when the tab regains
 *     focus, so all screens stay in sync with the database.
 *   • local mode   — prototype fallback when there is no session (or the API
 *     is unreachable): the original localStorage store, unchanged.
 *
 * Server mode ALSO provides:
 *   • serverNow — the company clock from the server (tenant timezone),
 *     re-evaluated every 30 seconds, used by /lib/meetings/status.ts to
 *     derive each meeting's phase (upcoming / ongoing / missed / completed).
 *   • a ONE-TIME migration of records the user created while the module was
 *     stuck in local mode (before the API was connected) into the tenant
 *     database, so nothing the user already created is lost.
 * ======================================================================= */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { store, STORE_KEY } from '@/lib/meetings/store';
import { serverStore } from '@/lib/meetings/server-store';
import { SEED_MEETING_IDS, SEED_BOOKING_IDS, SEED_MINUTE_IDS, SEED_ACTION_IDS, ROOMS } from '@/lib/meetings/seed';
import type { Database, MeetingInput, BookingInput, MinutesInput, ActionItemInput, RoomInput, Meeting, Room, RoomBooking, Minutes, ActionItem, Attachment } from '@/lib/meetings/types';
import { browserNow, shiftNow, type NowParts } from '@/lib/meetings/status';
import { getAuthHeaders } from '@/lib/token-storage';
import { useCompanyContextStore } from '@/store/companyContextStore';

export interface Toast {
  id: number;
  text: string;
  kind: 'success' | 'error' | 'info';
}

export type DataMode = 'server' | 'local';

/** Extra fields the server returns on the state snapshot (not in Database). */
interface StateResponse extends Database {
  serverNow?: NowParts & { tz?: string };
}

const MIGRATION_FLAG = '3boxes-hrms-meetings-server-migrated-v1';

interface Ctx {
  db: Database | null;
  mode: DataMode | null;
  /** Signed-in caller's role from GET /api/meetings/me (server mode) —
   * drives the admin-only room management controls. */
  role: string | null;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  dismissToast: (id: number) => void;
  /** Company clock (server/tenant timezone when signed in) for phase logic. */
  now: NowParts;
  actions: {
    createMeeting: (i: MeetingInput) => Promise<Meeting | undefined>;
    updateMeeting: (id: string, i: MeetingInput) => Promise<Meeting | undefined>;
    cancelMeeting: (id: string) => Promise<void | undefined>;
    completeMeeting: (id: string) => Promise<void | undefined>;
    reopenMeeting: (id: string) => Promise<void | undefined>;
    deleteMeeting: (id: string) => Promise<void | undefined>;
    setAttendance: (mid: string, eid: string, mark: 'attended' | 'missed') => Promise<void | undefined>;
    /** Meeting Invitations feature: admin retry of failed invitation
     * emails / cooldown-guarded reminder to non-responders. */
    resendInvitations: (meetingId: string, mode: 'resend' | 'reminder', employeeId?: string) => Promise<void | undefined>;
    createBooking: (i: BookingInput) => Promise<RoomBooking | undefined>;
    updateBooking: (id: string, i: BookingInput) => Promise<RoomBooking | undefined>;
    cancelBooking: (id: string) => Promise<void | undefined>;
    createRoom: (i: RoomInput) => Promise<Room | undefined>;
    updateRoom: (id: string, i: Partial<RoomInput>) => Promise<Room | undefined>;
    deleteRoom: (id: string) => Promise<'deleted' | 'retired' | undefined>;
    createMinutes: (i: MinutesInput) => Promise<Minutes | undefined>;
    updateMinutes: (id: string, i: MinutesInput) => Promise<Minutes | undefined>;
    deleteMinutes: (id: string) => Promise<void | undefined>;
    createActionItem: (i: ActionItemInput) => Promise<ActionItem | undefined>;
    updateActionItem: (id: string, i: ActionItemInput) => Promise<ActionItem | undefined>;
    setActionStatus: (id: string, s: ActionItem['status']) => Promise<void | undefined>;
    deleteActionItem: (id: string) => Promise<void | undefined>;
    resetDemoData: () => Promise<void | undefined>;
    uploadAttachment: (file: File, ctx: { meetingId?: string; minutesId?: string }, onProgress?: (pct: number) => void) => Promise<Attachment>;
    deleteAttachmentFile: (att: Attachment) => Promise<void>;
    getAttachmentBlob: (att: Attachment) => Promise<Blob>;
  };
}

const DataContext = createContext<Ctx | null>(null);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<Database | null>(null);
  const [mode, setMode] = useState<DataMode | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [serverNow, setServerNow] = useState<NowParts | null>(null);
  const [tick, setTick] = useState(0);
  const modeRef = useRef<DataMode | null>(null);
  /** Company scope (admin company switcher) — refetches the snapshot when
   * the selection changes so every meetings screen respects the same
   * tenant/company isolation the main HRMS uses. */
  const scopeQuery = useCompanyContextStore((s) => s.scopeQuery());
  const localUnsubRef = useRef<(() => void) | null>(null);
  const refreshingRef = useRef(false);
  const migratedRef = useRef(false);
  const serverAnchorRef = useRef<{ fetchedAt: number; parts: NowParts } | null>(null);

  const setModeBoth = (m: DataMode) => {
    modeRef.current = m;
    setMode(m);
  };

  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3400);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  /* --------------------------- backend selection -------------------------- */

  const refreshServer = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      const sq = useCompanyContextStore.getState().scopeQuery();
      const next = await serverStore.fetchState(sq) as StateResponse;
      setDb(next);
      if (next.serverNow) {
        serverAnchorRef.current = { fetchedAt: Date.now(), parts: next.serverNow };
        setServerNow(next.serverNow);
      }
    } catch {
      /* transient network error — keep the last snapshot on screen */
    } finally {
      refreshingRef.current = false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Signed in? → server-backed database mode.
      try {
        const sq = useCompanyContextStore.getState().scopeQuery();
        const res = await fetch(sq ? `/api/meetings/state?${sq}` : '/api/meetings/state', { headers: getAuthHeaders() });
        if (res.ok) {
          const data = (await res.json()) as StateResponse;
          if (cancelled) return;
          setModeBoth('server');
          if (data.serverNow) {
            serverAnchorRef.current = { fetchedAt: Date.now(), parts: data.serverNow };
            setServerNow(data.serverNow);
          }
          setDb({ ...data, version: 1 });
          // Caller's role (admin-only room management controls depend on it).
          try {
            const meRes = await fetch(sq ? `/api/meetings/me?${sq}` : '/api/meetings/me', { headers: getAuthHeaders() });
            if (meRes.ok) {
              const meData = (await meRes.json()) as { role?: string };
              if (!cancelled && meData?.role) setRole(meData.role);
            }
          } catch {
            /* role stays null — management controls stay hidden */
          }
          return;
        }
      } catch {
        /* fall through to local prototype mode */
      }
      if (cancelled) return;
      // No session (401) or API unreachable → local prototype store.
      setModeBoth('local');
      setDb(store.getDb());
      localUnsubRef.current = store.subscribe(() => setDb({ ...store.getDb() }));
    })();
    return () => {
      cancelled = true;
      if (localUnsubRef.current) {
        localUnsubRef.current();
        localUnsubRef.current = null;
      }
    };
  }, []);

  /* One-time migration: records the user created while the module ran in
   * local mode (because the API was previously broken) are carried over into
   * the tenant database so nothing is lost when server mode takes over.
   * Sample/seed records (fixed seed ids) are NEVER migrated. */
  useEffect(() => {
    if (mode !== 'server' || migratedRef.current) return;
    migratedRef.current = true;
    (async () => {
      try {
        if (typeof window === 'undefined') return;
        if (window.localStorage.getItem(MIGRATION_FLAG)) return;
        const raw = window.localStorage.getItem(STORE_KEY);
        if (!raw) {
          window.localStorage.setItem(MIGRATION_FLAG, '1');
          return;
        }
        let local: Database | null = null;
        try {
          local = JSON.parse(raw) as Database;
        } catch {
          local = null;
        }
        const state = db;
        if (!local || !state || !Array.isArray(local.meetings)) {
          window.localStorage.setItem(MIGRATION_FLAG, '1');
          return;
        }

        const serverEmployees = state.employees || [];
        const myId = state.currentUserId || '';
        const serverRoomByName = new Map((state.rooms || []).map((r) => [r.name, r.id]));
        const seedRoomIdToName = new Map(ROOMS.map((r) => [r.id, r.name]));
        // Prototype employee ids ('ta','ps',…) do not exist in the tenant DB —
        // keep ids that do exist, otherwise fall back to the signed-in user.
        const mapEmployee = (id: string) =>
          serverEmployees.some((e) => e.id === id) ? id : myId || id;
        const mapRoom = (roomId: string | null): string | null => {
          if (!roomId) return null;
          if (serverRoomByName.size === 0) return null;
          const name = seedRoomIdToName.get(roomId);
          return (name && serverRoomByName.get(name)) || null;
        };

        const localMeetings = local.meetings.filter((m) => !SEED_MEETING_IDS.has(m.id));
        const localBookings = local.bookings.filter((b) => !SEED_BOOKING_IDS.has(b.id));
        const localMinutes = local.minutesList.filter((x) => !SEED_MINUTE_IDS.has(x.id));
        const localActions = local.actionItems.filter((a) => !SEED_ACTION_IDS.has(a.id));

        if (localMeetings.length === 0 && localBookings.length === 0 && localMinutes.length === 0 && localActions.length === 0) {
          window.localStorage.setItem(MIGRATION_FLAG, '1');
          return;
        }

        // attachments: keep display metadata only — browser-local file
        // content cannot follow into the server store.
        const stripAttachments = (atts: Attachment[]): Attachment[] =>
          atts.map((a) => ({ name: a.name, size: a.size, sizeBytes: a.sizeBytes, kind: a.kind }));

        const idMap = new Map<string, string>(); // local meeting id → server id
        let migrated = 0;
        for (const m of localMeetings) {
          try {
            const created = await serverStore.createMeeting({
              title: m.title,
              description: m.description,
              agenda: m.agenda,
              notes: m.notes,
              date: m.date,
              startTime: m.startTime,
              endTime: m.endTime,
              type: m.type,
              organizerId: mapEmployee(m.organizerId),
              participantIds: Array.from(new Set(m.participantIds.map(mapEmployee))),
              department: m.department,
              roomId: mapRoom(m.roomId),
              meetingLink: m.meetingLink,
              attachments: stripAttachments(m.attachments || []),
            });
            if (created) {
              idMap.set(m.id, created.id);
              migrated++;
            }
          } catch {
            /* skip records the server rejects (e.g. duplicates) */
          }
        }

        for (const b of localBookings) {
          const roomId = mapRoom(b.roomId);
          if (!roomId) continue;
          try {
            await serverStore.createBooking({
              roomId,
              date: b.date,
              startTime: b.startTime,
              endTime: b.endTime,
              purpose: b.purpose,
              sendInvite: b.sendInvite,
              bookedById: mapEmployee(b.bookedById),
            });
          } catch { /* skip */ }
        }

        for (const x of localMinutes) {
          const newMeetingId = x.meetingId && idMap.get(x.meetingId);
          if (!newMeetingId) continue; // minutes of prototype meetings stay local
          try {
            await serverStore.createMinutes({
              meetingId: newMeetingId,
              summary: x.summary,
              keyPoints: x.keyPoints,
              decisions: x.decisions,
              attachments: stripAttachments(x.attachments || []),
            });
          } catch { /* skip */ }
        }

        for (const a of localActions) {
          const linkedMeeting = a.meetingId ? idMap.get(a.meetingId) : null;
          // unlinked items migrate too; items pointing at prototype meetings keep NULL
          try {
            await serverStore.createActionItem({
              title: a.title,
              meetingId: linkedMeeting ?? null,
              assignedToId: mapEmployee(a.assignedToId),
              department: a.department,
              dueDate: a.dueDate,
              priority: a.priority,
              status: a.status,
              description: a.description,
            });
          } catch { /* skip */ }
        }

        window.localStorage.setItem(MIGRATION_FLAG, '1');
        if (migrated > 0) {
          toast(`${migrated} meeting${migrated === 1 ? '' : 's'} carried over to the company database`, 'info');
          await refreshServer();
        }
      } catch {
        /* migration is best-effort — never block the module */
      }
    })();
  }, [mode, db, refreshServer, toast]);

  /* Keep the server snapshot fresh when the tab regains focus (another tab
   * or a colleague may have changed data meanwhile). */
  useEffect(() => {
    if (mode !== 'server') return;
    const onFocus = () => refreshServer();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [mode, refreshServer]);

  /* Refetch when the admin company switcher changes the company scope. */
  useEffect(() => {
    if (mode !== 'server') return;
    refreshServer();
  }, [mode, scopeQuery, refreshServer]);

  /* Company clock: anchored to the server clock and advanced locally every
   * 30 seconds so meeting phases (upcoming → ongoing → missed) transition
   * live without a page refresh. */
  useEffect(() => {
    const t = window.setInterval(() => setTick((v) => v + 1), 30000);
    return () => window.clearInterval(t);
  }, []);

  const now: NowParts = useMemo(() => {
    void tick;
    const anchor = serverAnchorRef.current;
    if (anchor) return shiftNow(anchor.parts, Date.now() - anchor.fetchedAt);
    return browserNow();
  }, [tick, serverNow]);

  /* ------------------------------- actions ------------------------------- */

  const wrap = useCallback(
    async <T,>(fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> => {
      try {
        const out = await fn();
        if (okMsg) toast(okMsg, 'success');
        return out;
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Something went wrong', 'error');
        return undefined;
      }
    },
    [toast]
  );

  const actions = useMemo<Ctx['actions']>(() => {
    const isServer = () => modeRef.current === 'server';
    const after = async <T,>(r: T): Promise<T> => {
      if (isServer()) await refreshServer(); // keep every screen in sync with the DB
      return r;
    };

    return {
      createMeeting: (i) => wrap(async () => after(isServer() ? await serverStore.createMeeting(i) : store.createMeeting(i)), 'Meeting scheduled successfully'),
      updateMeeting: (id, i) => wrap(async () => after(isServer() ? await serverStore.updateMeeting(id, i) : store.updateMeeting(id, i)), 'Meeting updated successfully'),
      cancelMeeting: (id) => wrap(async () => after(isServer() ? await serverStore.setMeetingStatus(id, 'cancelled') : store.setMeetingStatus(id, 'cancelled')), 'Meeting cancelled'),
      completeMeeting: (id) => wrap(async () => after(isServer() ? await serverStore.setMeetingStatus(id, 'completed') : store.setMeetingStatus(id, 'completed')), 'Meeting marked as completed'),
      reopenMeeting: (id) => wrap(async () => after(isServer() ? await serverStore.setMeetingStatus(id, 'scheduled') : store.setMeetingStatus(id, 'scheduled')), 'Meeting reopened'),
      deleteMeeting: (id) => wrap(async () => after(isServer() ? await serverStore.deleteMeeting(id) : store.deleteMeeting(id)), 'Meeting deleted'),
      setAttendance: (mid, eid, mark) => wrap(async () => after(isServer() ? await serverStore.setAttendance(mid, eid, mark) : store.setAttendance(mid, eid, mark)), undefined),
      resendInvitations: (mid, m, eid) => wrap(async () => {
        if (!isServer()) {
          toast('Invitation emails are a live-database feature — not available in prototype mode.', 'info');
          return;
        }
        const res = await serverStore.resendInvitations(mid, m, eid);
        const s = res?.summary;
        if (s) {
          toast(
            m === 'reminder'
              ? `Reminder emails: ${s.sent} sent, ${s.pending} pending, ${s.failed} failed, ${s.skipped} skipped (cooldown/already responded).`
              : `Invitation emails retried: ${s.sent} sent, ${s.pending} pending, ${s.failed} failed.`,
            s.failed + s.pending > 0 ? 'info' : 'success',
          );
        }
        await refreshServer();
      }, undefined),
      createBooking: (i) => wrap(async () => after(isServer() ? await serverStore.createBooking(i) : store.createBooking(i)), 'Room booked successfully'),
      updateBooking: (id, i) => wrap(async () => after(isServer() ? await serverStore.updateBooking(id, i) : store.updateBooking(id, i)), 'Booking updated'),
      cancelBooking: (id) => wrap(async () => after(isServer() ? await serverStore.cancelBooking(id) : store.cancelBooking(id)), 'Booking cancelled'),
      createRoom: (i) => wrap(async () => after(isServer() ? await serverStore.createRoom(i) : store.createRoom(i)), 'Meeting room added successfully'),
      updateRoom: (id, i) => wrap(async () => after(isServer() ? await serverStore.updateRoom(id, i) : store.updateRoom(id, i)), 'Meeting room updated'),
      deleteRoom: (id) => wrap(async () => after(isServer() ? await serverStore.deleteRoom(id) : store.deleteRoom(id)), 'Meeting room removed'),
      createMinutes: (i) => wrap(async () => after(isServer() ? await serverStore.createMinutes(i) : store.createMinutes(i)), 'Minutes saved'),
      updateMinutes: (id, i) => wrap(async () => after(isServer() ? await serverStore.updateMinutes(id, i) : store.updateMinutes(id, i)), 'Minutes updated'),
      deleteMinutes: (id) => wrap(async () => after(isServer() ? await serverStore.deleteMinutes(id) : store.deleteMinutes(id)), 'Minutes deleted'),
      createActionItem: (i) => wrap(async () => after(isServer() ? await serverStore.createActionItem(i) : store.createActionItem(i)), 'Action item created'),
      updateActionItem: (id, i) => wrap(async () => after(isServer() ? await serverStore.updateActionItem(id, i) : store.updateActionItem(id, i)), 'Action item updated'),
      setActionStatus: (id, s) => wrap(async () => after(isServer() ? await serverStore.setActionStatus(id, s) : store.setActionStatus(id, s)), 'Status updated'),
      deleteActionItem: (id) => wrap(async () => after(isServer() ? await serverStore.deleteActionItem(id) : store.deleteActionItem(id)), 'Action item deleted'),
      resetDemoData: () =>
        wrap(async () => {
          if (isServer()) {
            toast('Live database mode — demo reset is disabled to protect real records.', 'info');
            return;
          }
          store.reset();
        }, 'Demo data reset'),
      uploadAttachment: (file, ctx, onProgress) => (isServer() ? serverStore.uploadAttachment(file, ctx, onProgress) : store.uploadAttachment(file, ctx, onProgress)),
      deleteAttachmentFile: async (att) => {
        if (isServer() && att.id && att.url && !att.url.startsWith('local:')) {
          try {
            await serverStore.deleteAttachmentFile(att);
          } catch {
            /* metadata removal below is still attempted */
          }
          return;
        }
        if (att.id) store.deleteAttachmentFile(att.id);
      },
      getAttachmentBlob: (att) => (isServer() ? serverStore.getAttachmentBlob(att) : store.getAttachmentBlob(att)),
    };
  }, [wrap, refreshServer, toast]);

  return <DataContext.Provider value={{ db, mode, role, now, toasts, toast, dismissToast, actions }}>{children}</DataContext.Provider>;
}

export function useApp(): Ctx {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useApp must be used inside DataProvider');
  return ctx;
}
