'use client';
/* Toasts — stacked notifications for the Employee-Side Meetings screens. */
import React from 'react';
import { X } from 'lucide-react';
import { useMyMeetings } from './MyDataProvider';

export default function Toasts() {
  const { toasts, dismissToast } = useMyMeetings();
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
