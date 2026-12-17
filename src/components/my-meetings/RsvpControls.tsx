'use client';
/* =========================================================================
 * RsvpControls — the four-state invitation response (Accept / Tentative /
 * Decline, plus reset to Invited). Writes ONLY the signed-in employee's own
 * invitation through /api/meetings/my/invitations; the server rejects any
 * meeting they are not a participant of.
 * ======================================================================= */
import React from 'react';
import { Check, HelpCircle, X, RotateCcw } from 'lucide-react';
import { useMyMeetings } from './MyDataProvider';
import type { RsvpStatus } from './MyDataProvider';
import { RsvpBadge } from './ui';

export default function RsvpControls({ meetingId, current, compact }: { meetingId: string; current?: RsvpStatus; compact?: boolean }) {
  const { actions } = useMyMeetings();
  const [busy, setBusy] = React.useState(false);

  const respond = async (status: RsvpStatus) => {
    if (busy) return;
    setBusy(true);
    try {
      await actions.respondInvitation(meetingId, status);
    } finally {
      setBusy(false);
    }
  };

  if (!current) return null;

  const btn = (status: RsvpStatus, icon: React.ReactNode, label: string, cls: string) => (
    <button
      className={`btn sm ${current === status ? cls : 'ghost'}`}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        respond(status);
      }}
      style={{ padding: compact ? '2px 7px' : undefined, fontSize: compact ? 9 : undefined }}
    >
      {icon} {label}
    </button>
  );

  return (
    <div style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
      <RsvpBadge status={current} />
      {btn('accepted', <Check size={compact ? 9 : 11} />, 'Accept', 'soft')}
      {btn('tentative', <HelpCircle size={compact ? 9 : 11} />, 'Tentative', 'ghost')}
      {btn('declined', <X size={compact ? 9 : 11} />, 'Decline', 'ghost')}
      {current !== 'invited' && btn('invited', <RotateCcw size={compact ? 9 : 11} />, 'Reset', 'ghost')}
    </div>
  );
}
