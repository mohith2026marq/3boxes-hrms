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
 * ======================================================================= */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { store } from '@/lib/meetings/store';
import { serverStore } from '@/lib/meetings/server-store';
import type { Database, MeetingInput, BookingInput, MinutesInput, ActionItemInput, Meeting, RoomBooking, Minutes, ActionItem, Attachment } from '@/lib/meetings/types';
import { getAuthHeaders } from '@/lib/token-storage';

export interface Toast {
  id: number;
  text: string;
  kind: 'success' | 'error' | 'info';
}

export type DataMode = 'server' | 'local';

interface Ctx {
  db: Database | null;
  mode: DataMode | null;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  actions: {
    createMeeting: (i: MeetingInput) => Promise<Meeting | undefined>;
    updateMeeting: (id: string, i: MeetingInput) => Promise<Meeting | undefined>;
    cancelMeeting: (id: string) => Promise<void | undefined>;
    completeMeeting: (id: string) => Promise<void | undefined>;
    reopenMeeting: (id: string) => Promise<void | undefined>;
    deleteMeeting: (id: string) => Promise<void | undefined>;
    setAttendance: (mid: string, eid: string, mark: 'attended' | 'missed') => Promise<void | undefined>;
    createBooking: (i: BookingInput) => Promise<RoomBooking | undefined>;
    updateBooking: (id: string, i: BookingInput) => Promise<RoomBooking | undefined>;
    cancelBooking: (id: string) => Promise<void | undefined>;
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
  const [toasts, setToasts] = useState<Toast[]>([]);
  const modeRef = useRef<DataMode | null>(null);
  const localUnsubRef = useRef<(() => void) | null>(null);
  const refreshingRef = useRef(false);

  const setModeBoth = (m: DataMode) => {
    modeRef.current = m;
    setMode(m);
  };

  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3400);
  }, []);

  /* --------------------------- backend selection -------------------------- */

  const refreshServer = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      const next = await serverStore.fetchState();
      setDb(next);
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
        const res = await fetch('/api/meetings/state', { headers: getAuthHeaders() });
        if (res.ok) {
          const data = (await res.json()) as Database;
          if (cancelled) return;
          setModeBoth('server');
          setDb({ ...data, version: 1 });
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

  /* Keep the server snapshot fresh when the tab regains focus (another tab
   * or a colleague may have changed data meanwhile). */
  useEffect(() => {
    if (mode !== 'server') return;
    const onFocus = () => refreshServer();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [mode, refreshServer]);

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
      createBooking: (i) => wrap(async () => after(isServer() ? await serverStore.createBooking(i) : store.createBooking(i)), 'Room booked successfully'),
      updateBooking: (id, i) => wrap(async () => after(isServer() ? await serverStore.updateBooking(id, i) : store.updateBooking(id, i)), 'Booking updated'),
      cancelBooking: (id) => wrap(async () => after(isServer() ? await serverStore.cancelBooking(id) : store.cancelBooking(id)), 'Booking cancelled'),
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

  return <DataContext.Provider value={{ db, mode, toasts, toast, actions }}>{children}</DataContext.Provider>;
}

export function useApp(): Ctx {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useApp must be used inside DataProvider');
  return ctx;
}
