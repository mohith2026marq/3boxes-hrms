'use client';
/* =========================================================================
 * 3Boxes HRMS — Meetings Module · shared UI atoms
 * ======================================================================= */
import React from 'react';
import { X } from 'lucide-react';
import type { Employee, MeetingStatus, ActionStatus, Priority, Attachment, Meeting } from '@/lib/meetings/types';
import { meetingPhase, PHASE_BADGES, type NowParts } from '@/lib/meetings/status';
import { useApp } from './DataProvider';

/* ------------------------------ Avatar / faces -------------------------- */
export function Avatar({ e, size = 22, ring = true }: { e: Employee; size?: number; ring?: boolean }) {
  const bg = `linear-gradient(135deg, hsl(${e.hue},78%,52%), hsl(${(e.hue + 40) % 360},72%,38%))`;
  return (
    <span
      className="face"
      title={e.name}
      style={{ width: size, height: size, background: bg, border: ring ? undefined : 'none', fontSize: Math.round(size * 0.4), flex: 'none' }}
    >
      {e.initials}
    </span>
  );
}

export function FacePile({ ids, employees, max = 3 }: { ids: string[]; employees: Employee[]; max?: number }) {
  const shown = ids.slice(0, max).map((id) => employees.find((e) => e.id === id)).filter(Boolean) as Employee[];
  const rest = ids.length - shown.length;
  return (
    <span className="face-pile">
      {shown.map((e) => (
        <Avatar key={e.id} e={e} />
      ))}
      {rest > 0 && <span className="plus">+{rest}</span>}
    </span>
  );
}

/* ------------------------------ badges ---------------------------------- */
/** Stored-status badge (kept for raw data views). */
export function MeetingBadge({ s }: { s: MeetingStatus }) {
  const map: Record<MeetingStatus, { cls: string; label: string }> = {
    scheduled: { cls: 'blue', label: 'Scheduled' },
    completed: { cls: 'green', label: 'Completed' },
    cancelled: { cls: 'slate', label: 'Cancelled' },
  };
  const v = map[s];
  return <span className={`bdg ${v.cls}`}>{v.label}</span>;
}

/** EFFECTIVE status badge — derives the phase from the company clock so a
 * past meeting that nobody attended shows as Missed, not Scheduled. */
export function PhaseBadge({ m, now }: { m: Meeting; now?: NowParts }) {
  const { now: ctxNow } = useApp();
  const phase = meetingPhase(m, now ?? ctxNow);
  const v = PHASE_BADGES[phase];
  return <span className={`bdg ${v.cls}`}>{v.label}</span>;
}

export function StatusBadge({ s }: { s: ActionStatus }) {
  const map: Record<ActionStatus, { cls: string; label: string }> = {
    pending: { cls: 'amber', label: 'Pending' },
    'in-progress': { cls: 'blue', label: 'In Progress' },
    completed: { cls: 'green', label: 'Completed' },
  };
  const v = map[s];
  return <span className={`bdg ${v.cls}`}>{v.label}</span>;
}

export function PriorityBadge({ p }: { p: Priority }) {
  const map: Record<Priority, { cls: string; label: string }> = {
    high: { cls: 'red', label: 'High' },
    medium: { cls: 'amber', label: 'Medium' },
    low: { cls: 'green', label: 'Low' },
  };
  const v = map[p];
  return <span className={`bdg ${v.cls}`}>{v.label}</span>;
}

export function OverdueBadge() {
  return <span className="bdg red">Overdue</span>;
}
export function DueSoonBadge() {
  return <span className="bdg amber">Due Soon</span>;
}

/* ------------------------------ modal ----------------------------------- */
export function Modal({
  title,
  icon,
  onClose,
  children,
  wide,
  foot,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  foot?: React.ReactNode;
}) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          {icon}
          <h3>{title}</h3>
          <button className="x" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {foot && <div className="modal-foot">{foot}</div>}
      </div>
    </div>
  );
}

/* ------------------------------ menu popover ----------------------------- */
export function Menu({ items, onClose }: { items: { label: string; onClick: () => void; danger?: boolean; icon?: React.ReactNode }[]; onClose: () => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [onClose]);
  return (
    <div className="menu" ref={ref} style={{ position: 'absolute', top: '100%', right: 0 }}>
      {items.map((it) => (
        <button
          key={it.label}
          className={it.danger ? 'danger' : ''}
          onClick={() => {
            it.onClick();
            onClose();
          }}
        >
          {it.icon}
          {it.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------ toasts ----------------------------------- */
export function Toasts() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast${t.kind === 'error' ? ' err' : ''}`}>
          <span style={{ flex: 1 }}>{t.kind === 'error' ? '⚠' : '✓'} {t.text}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => dismissToast(t.id)}
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex', padding: 0, marginLeft: 6, opacity: 0.6 }}
          >
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ empty state ------------------------------ */
export function Empty({ text }: { text: string }) {
  return <div className="empty">⌀<br />{text}</div>;
}

/* ------------------------------ attachments ------------------------------ */
export function AttachmentIcon({ kind }: { kind: Attachment['kind'] }) {
  if (kind === 'pdf') return <FileIcon d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M9 13h6 M9 17h4" />;
  return <FileIcon d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M9 13h6 M9 17h4" />;
}
function FileIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
