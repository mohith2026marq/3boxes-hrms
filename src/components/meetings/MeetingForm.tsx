'use client';
/* =========================================================================
 * MeetingForm — shared form for Schedule Meeting page and the edit modal.
 * One implementation, two usages; validation identical everywhere.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { CalendarDays, Clock3, Link2, Copy, FilePlus2, Users2, Building2, DoorOpen, Search, X } from 'lucide-react';
import type { Attachment, AttachmentKind, Employee, ID, MeetingInput, MeetingType } from '@/lib/meetings/types';
import type { Database } from '@/lib/meetings/types';
import { fromMin, toMin, fmtTime, addDaysISO, todayYMD, roomConflict } from '@/lib/meetings/utils';
import { Avatar } from './ui';

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const TIME_SLOTS: string[] = (() => {
  const out: string[] = [];
  for (let h = 0; h < 24; h++) for (const m of [0, 30]) out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  return out;
})();

export interface FormState {
  title: string;
  date: string;
  startTime: string;
  duration: number; // minutes
  type: MeetingType;
  meetingLink: string;
  description: string;
  notes: string;
  organizerId: ID;
  participantIds: ID[];
  department: string;
  roomId: ID | null;
  attachments: Attachment[];
}

export function emptyForm(organizerId: ID, department: string): FormState {
  return {
    title: '',
    date: todayYMD(),
    startTime: '10:00',
    duration: 60,
    type: 'online',
    meetingLink: '',
    description: '',
    notes: '',
    organizerId,
    participantIds: [],
    department,
    roomId: null,
    attachments: [],
  };
}

export function fromMeetingInput(i: MeetingInput): FormState {
  return {
    title: i.title,
    date: i.date,
    startTime: i.startTime,
    duration: Math.max(15, toMin(i.endTime) - toMin(i.startTime)),
    type: i.type,
    meetingLink: i.meetingLink ?? '',
    description: i.description,
    notes: i.notes,
    organizerId: i.organizerId,
    participantIds: [...i.participantIds],
    department: i.department,
    roomId: i.roomId,
    attachments: [...i.attachments],
  };
}

export function toMeetingInput(f: FormState): MeetingInput {
  const end = Math.min(toMin(f.startTime) + f.duration, 23 * 60 + 59);
  return {
    title: f.title.trim(),
    description: f.description.trim(),
    agenda: f.description.trim(),
    notes: f.notes.trim(),
    date: f.date,
    startTime: f.startTime,
    endTime: fromMin(end),
    type: f.type,
    organizerId: f.organizerId,
    participantIds: f.participantIds,
    department: f.department,
    roomId: f.type === 'online' ? null : f.roomId,
    meetingLink: f.type === 'in-person' ? null : f.meetingLink.trim() || null,
    attachments: f.attachments,
  };
}

export function validate(f: FormState): Record<string, string> {
  const errs: Record<string, string> = {};
  if (!f.title.trim()) errs.title = 'Meeting title is required';
  if (!f.date) errs.date = 'Date is required';
  if (f.participantIds.length === 0) errs.participants = 'Select at least one participant';
  if (f.type !== 'online' && !f.roomId) errs.room = 'Select a meeting room for in-person / hybrid meetings';
  if (f.type !== 'in-person' && !f.meetingLink.trim()) errs.link = 'A meeting link is required for online / hybrid meetings';
  const end = toMin(f.startTime) + f.duration;
  if (end > 24 * 60 - 1) errs.duration = 'Meeting would cross midnight — pick an earlier start or shorter duration';
  return errs;
}

export function endTimeOf(f: FormState): string {
  return fromMin(Math.min(toMin(f.startTime) + f.duration, 23 * 60 + 59));
}

export function genLink(): string {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `https://meet.3boxes.com/${rnd}`;
}

/* ------------------------------ form component --------------------------- */

export default function MeetingForm({
  value,
  onChange,
  db,
  errors,
  compact,
}: {
  value: FormState;
  onChange: (f: FormState) => void;
  db: Database;
  errors: Record<string, string>;
  compact?: boolean;
}) {
  const f = value;
  const set = (patch: Partial<FormState>) => onChange({ ...f, ...patch });
  const employees = db.employees;
  const departments = useMemo(() => Array.from(new Set(employees.map((e) => e.department))).sort(), [employees]);

  /* room availability for the currently picked slot */
  const roomStatus = useMemo(() => {
    if (!f.roomId || f.type === 'online') return null;
    const end = endTimeOf(f);
    const conflict = roomConflict(f.roomId, { date: f.date, startTime: f.startTime, endTime: end }, db.meetings, db.bookings);
    return conflict ? { busy: true, label: conflict.label } : { busy: false, label: '' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.roomId, f.date, f.startTime, f.duration, f.type, db]);

  const [inviteSearch, setInviteSearch] = useState('');
  const [scope, setScope] = useState<'team' | 'department' | 'all'>('all');

  /* keep a generated link available for online/hybrid meetings */
  React.useEffect(() => {
    if (f.type !== 'in-person' && !f.meetingLink) {
      onChange({ ...f, meetingLink: genLink() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.type]);
  const currentUser = employees.find((e) => e.id === db.currentUserId);

  const inviteList = useMemo(() => {
    let list = employees.filter((e) => e.id !== f.organizerId);
    if (scope === 'team') list = list.filter((e) => currentUser && e.department === currentUser.department);
    if (scope === 'department') list = list.filter((e) => e.department === f.department);
    if (inviteSearch.trim()) list = list.filter((e) => e.name.toLowerCase().includes(inviteSearch.trim().toLowerCase()));
    return list;
  }, [employees, scope, inviteSearch, f.department, f.organizerId, currentUser]);

  const toggleParticipant = (id: ID) => {
    const has = f.participantIds.includes(id);
    set({ participantIds: has ? f.participantIds.filter((p) => p !== id) : [...f.participantIds, id] });
  };

  const addAttachment = () => {
    const name = window.prompt('Attachment file name (e.g. Report.pdf, Slides.pptx)')?.trim();
    if (!name) return;
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const kind: AttachmentKind = (['pdf', 'pptx', 'docx', 'xlsx'] as AttachmentKind[]).includes(ext as AttachmentKind) ? (ext as AttachmentKind) : 'other';
    const size = `${(0.5 + Math.random() * 3).toFixed(1)} MB`;
    set({ attachments: [...f.attachments, { name, size, kind }] });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(f.meetingLink);
    } catch {
      /* clipboard unavailable — non-blocking */
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 12 : 18 }}>
      {/* ---------- Meeting Details card ---------- */}
      <section className="card" style={{ padding: 16 }}>
        <div className="card-head" style={{ padding: '0 0 10px', borderBottom: '1px solid #f0f3f8' }}>
          <span className="tile sm blue">
            <CalendarDays size={13} />
          </span>
          <h3>Meeting Details</h3>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr 1fr' : '2fr 1fr 1fr 1fr', gap: 12, marginTop: 12 }}>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label>
              Meeting Title <span className="req">*</span>
            </label>
            <div className="inp">
              <input
                placeholder="e.g. Q4 Business Review Meeting"
                value={f.title}
                onChange={(e) => set({ title: e.target.value })}
              />
            </div>
            {errors.title && <span className="error-text">{errors.title}</span>}
          </div>
          <div className="field">
            <label>
              Date <span className="req">*</span>
            </label>
            <div className="inp">
              <CalendarDays size={14} />
              <input type="date" value={f.date} min={todayYMD()} onChange={(e) => set({ date: e.target.value })} />
            </div>
            {errors.date && <span className="error-text">{errors.date}</span>}
          </div>
          <div className="field">
            <label>
              Start Time <span className="req">*</span>
            </label>
            <div className="inp">
              <Clock3 size={14} />
              <select value={f.startTime} onChange={(e) => set({ startTime: e.target.value })}>
                {TIME_SLOTS.map((t) => (
                  <option key={t} value={t}>
                    {fmtTime(t)}
                  </option>
                ))}
              </select>
              <svg className="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
          </div>
          <div className="field">
            <label>
              Duration <span className="req">*</span>
            </label>
            <div className="inp">
              <Clock3 size={14} />
              <select value={f.duration} onChange={(e) => set({ duration: Number(e.target.value) })}>
                {DURATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d < 60 ? `${d} min` : d === 60 ? '1 Hour' : `${Math.floor(d / 60)} hr ${d % 60 ? (d % 60) + ' min' : ''}`.trim()}
                  </option>
                ))}
              </select>
              <svg className="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
            {errors.duration && <span className="error-text">{errors.duration}</span>}
          </div>
          <div className="field">
            <label>End Time</label>
            <div className="inp disabled">
              <Clock3 size={14} />
              <input disabled value={fmtTime(endTimeOf(f))} />
            </div>
            <span className="hint">Auto-computed — must be after the start time</span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : '1.2fr 1.8fr', gap: 12, marginTop: 12 }}>
          <div className="field">
            <label>
              Meeting Type <span className="req">*</span>
            </label>
            <div className="type-pills" role="tablist">
              <button className={f.type === 'online' ? 'on' : ''} onClick={() => set({ type: 'online', meetingLink: f.meetingLink || genLink() })}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m16 13 2.2 2.2a1 1 0 0 0 1.4 0L22 13V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16" />
                  <path d="m8 9 4 3-4 3V9z" fill="currentColor" stroke="none" />
                </svg>
                Online
              </button>
              <button className={f.type === 'in-person' ? 'on green' : ''} onClick={() => set({ type: 'in-person' })}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z" />
                  <circle cx="12" cy="10" r="2.5" />
                </svg>
                In Person
              </button>
              <button className={f.type === 'hybrid' ? 'on violet' : ''} onClick={() => set({ type: 'hybrid', meetingLink: f.meetingLink || genLink() })}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M2 20V4h20v16" opacity=".5" />
                  <path d="m16 13 2.2 2.2a1 1 0 0 0 1.4 0L22 13V7a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v6z" />
                </svg>
                Hybrid
              </button>
            </div>
          </div>
          {f.type !== 'in-person' && (
            <div className="field">
              <label>
                Meeting Link <span className="req">*</span>
              </label>
              <div className="inp">
                <Link2 size={14} />
                <input placeholder="https://meet.3boxes.com/…" value={f.meetingLink} onChange={(e) => set({ meetingLink: e.target.value })} />
                <button type="button" className="chev-btn" onClick={copyLink} title="Copy link">
                  <Copy size={11} /> Copy
                </button>
              </div>
              <span className="hint">Auto-generated — you can replace it with your own link.</span>
              {errors.link && <span className="error-text">{errors.link}</span>}
            </div>
          )}
        </div>

        <div className="field" style={{ marginTop: 12 }}>
          <label>Description (Optional)</label>
          <div className="inp textarea">
            <textarea rows={3} placeholder="What is this meeting about?" value={f.description} onChange={(e) => set({ description: e.target.value })} />
          </div>
          <span className="textarea-counter">{f.description.length}/500</span>
        </div>
      </section>

      {/* ---------- Invitees card ---------- */}
      <section className="card" style={{ padding: 16 }}>
        <div className="card-head" style={{ padding: '0 0 10px', borderBottom: '1px solid #f0f3f8' }}>
          <span className="tile sm purple">
            <Users2 size={13} />
          </span>
          <h3>Invitees</h3>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
          <div className="inp" style={{ flex: '1 1 220px' }}>
            <Search size={14} />
            <input placeholder="Search employees…" value={inviteSearch} onChange={(e) => setInviteSearch(e.target.value)} />
          </div>
          <div className="chips-row">
            <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>Select from:</span>
            <button className={`chip${scope === 'team' ? ' on' : ''}`} onClick={() => setScope('team')}>
              My Team
            </button>
            <button className={`chip${scope === 'department' ? ' on' : ''}`} onClick={() => setScope('department')}>
              Department
            </button>
            <button className={`chip${scope === 'all' ? ' on' : ''}`} onClick={() => setScope('all')}>
              All Employees
            </button>
          </div>
        </div>

        <div style={{ marginTop: 10 }}>
          <div className="field">
            <label>
              Organizer <span className="req">*</span>
            </label>
            <div className="inp">
              <Users2 size={14} />
              <select value={f.organizerId} onChange={(e) => set({ organizerId: e.target.value })}>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} — {e.role}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '10px 0 8px', flexWrap: 'wrap' }}>
          {f.participantIds.map((id) => {
            const emp = employees.find((x) => x.id === id);
            if (!emp) return null;
            return (
              <span key={id} className="attendee">
                <Avatar e={emp} size={22} />
                {emp.name}
                <button onClick={() => toggleParticipant(id)} aria-label={`Remove ${emp.name}`}>
                  <X size={11} />
                </button>
              </span>
            );
          })}
          <span style={{ fontSize: 11.5, color: 'var(--ink)', fontWeight: 700 }}>{f.participantIds.length} Members Selected</span>
        </div>
        {errors.participants && <span className="error-text">{errors.participants}</span>}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 7, marginTop: 6 }}>
          {inviteList.map((e) => {
            const on = f.participantIds.includes(e.id);
            return (
              <button
                key={e.id}
                onClick={() => toggleParticipant(e.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 9, padding: '7px 10px', borderRadius: 10,
                  border: on ? '1.5px solid var(--blue)' : '1px solid var(--border)', background: on ? 'var(--blue-soft)' : '#fff',
                  cursor: 'pointer', textAlign: 'left',
                }}
              >
                <Avatar e={e} size={24} ring={false} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 11.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</span>
                  <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>{e.role}</span>
                </span>
              </button>
            );
          })}
          {inviteList.length === 0 && <span className="hint">No employees match the current filter.</span>}
        </div>
      </section>

      {/* ---------- Setup card (department / room / attachments / notes) ---------- */}
      <section className="card" style={{ padding: 16 }}>
        <div className="card-head" style={{ padding: '0 0 10px', borderBottom: '1px solid #f0f3f8' }}>
          <span className="tile sm orange">
            <Building2 size={13} />
          </span>
          <h3>Meeting Setup</h3>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr 1fr' : '1fr 1fr 1fr', gap: 12, marginTop: 12 }}>
          <div className="field">
            <label>
              Department <span className="req">*</span>
            </label>
            <div className="inp">
              <Building2 size={14} />
              <select value={f.department} onChange={(e) => set({ department: e.target.value })}>
                {departments.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label>
              Meeting Room {f.type !== 'online' && <span className="req">*</span>}
            </label>
            <div className="inp">
              <DoorOpen size={14} />
              <select value={f.roomId ?? ''} onChange={(e) => set({ roomId: e.target.value || null })} disabled={f.type === 'online'}>
                <option value="">— Select room —</option>
                {db.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.capacity} seats)
                  </option>
                ))}
              </select>
            </div>
            {f.roomId && roomStatus && (
              <span className={roomStatus.busy ? 'error-text' : 'hint'}>
                {roomStatus.busy ? `Unavailable at this slot (conflicts with “${roomStatus.label}”)` : `Available on ${f.date} — conflict check passed`}
              </span>
            )}
            {errors.room && <span className="error-text">{errors.room}</span>}
            {f.type === 'online' && <span className="hint">Not needed for online meetings.</span>}
          </div>
          <div className="field">
            <label>Attachments</label>
            <button type="button" className="btn ghost sm" onClick={addAttachment} style={{ width: '100%', height: 38 }}>
              <FilePlus2 size={13} /> Add Attachment
            </button>
            {f.attachments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {f.attachments.map((a, i) => (
                  <span key={a.name + i} className="attendee">
                    {a.name}
                    <small style={{ color: 'var(--faint)', fontWeight: 500 }}>{a.size}</small>
                    <button onClick={() => set({ attachments: f.attachments.filter((_, j) => j !== i) })}>
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="field" style={{ marginTop: 12 }}>
          <label>Additional Notes</label>
          <div className="inp textarea">
            <textarea rows={2} placeholder="Anything the invitees should know beforehand…" value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
          </div>
        </div>
      </section>
    </div>
  );
}

/* --------------------------- suggested slots ----------------------------- */
export function suggestedSlots(db: Database): { date: string; startTime: string; endTime: string }[] {
  const today = todayYMD();
  const tomorrow = addDaysISO(today, 1);
  return [
    { date: today, startTime: '10:00', endTime: '11:00' },
    { date: today, startTime: '14:00', endTime: '15:00' },
    { date: tomorrow, startTime: '11:00', endTime: '12:00' },
  ];
}

/** A slot is "free" when the current user is not already in an overlapping meeting. */
export function slotFree(db: Database, date: string, start: string, end: string): boolean {
  const uid = db.currentUserId;
  return !db.meetings.some(
    (m) =>
      m.status !== 'cancelled' &&
      (m.organizerId === uid || m.participantIds.includes(uid)) &&
      m.date === date &&
      toMin(m.startTime) < toMin(end) &&
      toMin(start) < toMin(m.endTime)
  );
}
