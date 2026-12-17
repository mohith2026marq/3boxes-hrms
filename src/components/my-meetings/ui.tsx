'use client';
/* =========================================================================
 * 3Boxes HRMS — Employee-Side Meetings · shared UI atoms
 * -------------------------------------------------------------------------
 * Self-contained copies of the pure atoms from components/meetings/ui.tsx
 * (Avatar, FacePile, Modal, Menu, badges) so the employee pages render with
 * the exact same design language as the admin module, without importing the
 * admin DataProvider context. Toasts live in MyDataProvider.
 * ======================================================================= */
import React from 'react';
import { X } from 'lucide-react';
import type { Employee, Meeting, ActionStatus, Priority } from '@/lib/meetings/types';
import { meetingPhase, PHASE_BADGES, type NowParts } from '@/lib/meetings/status';

/* ------------------------------ avatar / faces -------------------------- */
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
/** EFFECTIVE status badge — derives the phase from the company clock. */
export function PhaseBadge({ m, now }: { m: Meeting; now: NowParts }) {
  const phase = meetingPhase(m, now);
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

/** RSVP badge for invitation responses (Employee-Side Meetings). */
export function RsvpBadge({ status }: { status: string }) {
  const map: Record<string, { cls: string; label: string }> = {
    invited: { cls: 'blue', label: 'Invited' },
    accepted: { cls: 'green', label: 'Accepted' },
    tentative: { cls: 'amber', label: 'Tentative' },
    declined: { cls: 'red', label: 'Declined' },
  };
  const v = map[status] || map.invited;
  return <span className={`bdg ${v.cls}`}>{v.label}</span>;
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
export function Menu({
  items,
  onClose,
}: {
  items: { label: string; onClick: () => void; danger?: boolean; icon?: React.ReactNode }[];
  onClose: () => void;
}) {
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

/* ------------------------------ empty state ------------------------------ */
export function Empty({ text }: { text: string }) {
  return <div className="empty">⌀<br />{text}</div>;
}
