'use client';
/* =========================================================================
 * DataProvider — bridges the central store into React. Every screen reads
 * the SAME db snapshot, so a change made anywhere (schedule, book, minutes,
 * actions) is reflected everywhere immediately.
 * ======================================================================= */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { store } from '@/lib/meetings/store';
import type { Database, MeetingInput, BookingInput, MinutesInput, ActionItemInput, Meeting, RoomBooking, Minutes, ActionItem, Attachment } from '@/lib/meetings/types';

export interface Toast {
  id: number;
  text: string;
  kind: 'success' | 'error' | 'info';
}

interface Ctx {
  db: Database | null;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  actions: {
    createMeeting: (i: MeetingInput) => Meeting;
    updateMeeting: (id: string, i: MeetingInput) => Meeting;
    cancelMeeting: (id: string) => void;
    completeMeeting: (id: string) => void;
    reopenMeeting: (id: string) => void;
    deleteMeeting: (id: string) => void;
    setAttendance: (mid: string, eid: string, mark: 'attended' | 'missed') => void;
    createBooking: (i: BookingInput) => RoomBooking;
    updateBooking: (id: string, i: BookingInput) => RoomBooking;
    cancelBooking: (id: string) => void;
    createMinutes: (i: MinutesInput) => Minutes;
    updateMinutes: (id: string, i: MinutesInput) => Minutes;
    deleteMinutes: (id: string) => void;
    createActionItem: (i: ActionItemInput) => ActionItem;
    updateActionItem: (id: string, i: ActionItemInput) => ActionItem;
    setActionStatus: (id: string, s: ActionItem['status']) => void;
    deleteActionItem: (id: string) => void;
    resetDemoData: () => void;
    uploadAttachment: (file: File, ctx: { meetingId?: string; minutesId?: string }, onProgress?: (pct: number) => void) => Promise<Attachment>;
    deleteAttachmentFile: (att: Attachment) => void;
    getAttachmentBlob: (att: Attachment) => Promise<Blob>;
  };
}

const DataContext = createContext<Ctx | null>(null);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<Database | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    setDb(store.getDb());
    return store.subscribe(() => setDb({ ...store.getDb() }));
  }, []);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3400);
  }, []);

  const wrap = useCallback(
    <T,>(fn: () => T, okMsg?: string): T | undefined => {
      try {
        const out = fn();
        if (okMsg) toast(okMsg, 'success');
        return out;
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Something went wrong', 'error');
        return undefined;
      }
    },
    [toast]
  );

  const actions = useMemo<Ctx['actions']>(
    () => ({
      createMeeting: (i) => wrap(() => store.createMeeting(i), 'Meeting scheduled successfully') as Meeting,
      updateMeeting: (id, i) => wrap(() => store.updateMeeting(id, i), 'Meeting updated successfully') as Meeting,
      cancelMeeting: (id) => wrap(() => store.setMeetingStatus(id, 'cancelled'), 'Meeting cancelled'),
      completeMeeting: (id) => wrap(() => store.setMeetingStatus(id, 'completed'), 'Meeting marked as completed'),
      reopenMeeting: (id) => wrap(() => store.setMeetingStatus(id, 'scheduled'), 'Meeting reopened'),
      deleteMeeting: (id) => wrap(() => store.deleteMeeting(id), 'Meeting deleted'),
      setAttendance: (mid, eid, mark) => wrap(() => store.setAttendance(mid, eid, mark)),
      createBooking: (i) => wrap(() => store.createBooking(i), 'Room booked successfully') as RoomBooking,
      updateBooking: (id, i) => wrap(() => store.updateBooking(id, i), 'Booking updated') as RoomBooking,
      cancelBooking: (id) => wrap(() => store.cancelBooking(id), 'Booking cancelled'),
      createMinutes: (i) => wrap(() => store.createMinutes(i), 'Minutes saved') as Minutes,
      updateMinutes: (id, i) => wrap(() => store.updateMinutes(id, i), 'Minutes updated') as Minutes,
      deleteMinutes: (id) => wrap(() => store.deleteMinutes(id), 'Minutes deleted'),
      createActionItem: (i) => wrap(() => store.createActionItem(i), 'Action item created') as ActionItem,
      updateActionItem: (id, i) => wrap(() => store.updateActionItem(id, i), 'Action item updated') as ActionItem,
      setActionStatus: (id, s) => wrap(() => store.setActionStatus(id, s), 'Status updated'),
      deleteActionItem: (id) => wrap(() => store.deleteActionItem(id), 'Action item deleted'),
      resetDemoData: () => wrap(() => store.reset(), 'Demo data reset'),
      uploadAttachment: (file, ctx, onProgress) => store.uploadAttachment(file, ctx, onProgress),
      deleteAttachmentFile: (att) => { if (att.id) store.deleteAttachmentFile(att.id); },
      getAttachmentBlob: (att) => store.getAttachmentBlob(att),
    }),
    [wrap]
  );

  return <DataContext.Provider value={{ db, toasts, toast, actions }}>{children}</DataContext.Provider>;
}

export function useApp(): Ctx {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useApp must be used inside DataProvider');
  return ctx;
}
