'use client';
/* =========================================================================
 * MeetingModal — the single shared detail dialog for meetings, used from
 * the dashboard rows, calendar, search results and All Meetings table.
 * View · Edit/Reschedule · Cancel · Delete · Join · attendance marking.
 * ======================================================================= */
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarDays, Clock, MapPin, Users, Link2, ExternalLink, Copy, Pencil, Ban, Trash2, FileText, ListChecks, Check, XCircle, RotateCcw, CheckCircle2, Mail, BellRing } from 'lucide-react';
import { useApp } from './DataProvider';
import type { Meeting } from '@/lib/meetings/types';
import { meetingPhase, canJoinNow, PHASE_BADGES } from '@/lib/meetings/status';
import { fmtDate, fmtRange, durationLabel, fmtDateShort, weekday } from '@/lib/meetings/utils';
import { Avatar, FacePile, Modal } from './ui';
import MeetingForm, { fromMeetingInput, toMeetingInput, validate, FormState } from './MeetingForm';

function JoinCard({ meeting, onToast, joinable }: { meeting: Meeting; onToast: (t: string, k?: 'success' | 'error' | 'info') => void; joinable: boolean }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(meeting.meetingLink || '');
      onToast('Meeting link copied', 'success');
    } catch {
      onToast('Could not access the clipboard', 'error');
    }
  };
  return (
    <div style={{ background: 'var(--blue-soft)', border: '1px solid #c9dcfb', borderRadius: 12, padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#1d4ed8' }}>
        <Link2 size={14} />
        Join Meeting
      </div>
      <div style={{ fontSize: 11.5, margin: '7px 0 10px', wordBreak: 'break-all', color: '#1e40af' }}>{meeting.meetingLink}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn soft sm" onClick={() => meeting.meetingLink && window.open(meeting.meetingLink, '_blank', 'noopener')}>
          <ExternalLink size={12} /> Open link
        </button>
        <button className="btn ghost sm" onClick={copy}>
          <Copy size={12} /> Copy
        </button>
      </div>
      {!joinable && (
        <p style={{ fontSize: 9.5, color: 'var(--muted)', marginTop: 8 }}>
          Joining opens at the meeting&rsquo;s scheduled time — this window is not open yet (or has already passed).
        </p>
      )}
    </div>
  );
}

export default function MeetingModal({ meeting, onClose }: { meeting: Meeting | null; onClose: () => void }) {
  const { db, actions, toast, now } = useApp();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [confirm, setConfirm] = useState<null | 'cancel' | 'delete'>(null);

  if (!meeting || !db) return null;
  const live = db.meetings.find((m) => m.id === meeting.id); // always reflect latest data
  if (!live) return null;
  const room = db.rooms.find((r) => r.id === live.roomId);
  const organizer = db.employees.find((e) => e.id === live.organizerId);
  const minutes = db.minutesList.find((m) => m.meetingId === live.id);
  const actionItems = db.actionItems.filter((a) => a.meetingId === live.id);
  const participants = live.participantIds.map((id) => db.employees.find((e) => e.id === id)).filter(Boolean);
  const errs = form ? validate(form) : {};
  // Effective phase from the company clock — drives Join / attendance / completion.
  const phase = meetingPhase(live, now);
  const joinable = canJoinNow(live, now);
  const attendanceEditable = phase === 'ongoing' || phase === 'completed' || phase === 'missed';

  const startEdit = () => {
    setForm(fromMeetingInput({
      title: live.title, description: live.description, agenda: live.agenda, notes: live.notes,
      date: live.date, startTime: live.startTime, endTime: live.endTime, type: live.type,
      organizerId: live.organizerId, participantIds: live.participantIds, department: live.department,
      roomId: live.roomId, meetingLink: live.meetingLink, attachments: live.attachments,
    }));
    setEditing(true);
  };

  const save = async () => {
    if (!form) return;
    if (Object.keys(errs).length > 0) {
      toast('Please fix the highlighted fields', 'error');
      return;
    }
    const updated = await actions.updateMeeting(live.id, toMeetingInput(form));
    if (updated) setEditing(false);
  };

  return (
    <Modal
      wide
      icon={<span className="tile sm blue"><CalendarDays size={13} /></span>}
      title={editing ? 'Edit / Reschedule Meeting' : live.title}
      onClose={onClose}
      foot={
        editing ? (
          <>
            <button className="btn ghost" onClick={() => setEditing(false)}>
              Discard changes
            </button>
            <div className="right" style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
              <button className="btn ghost" onClick={onClose}>
                <XCircle size={13} /> Cancel
              </button>
              <button className="btn primary" onClick={save}>
                <CheckCircle2 size={13} /> Save Changes
              </button>
            </div>
          </>
        ) : (
          <>
            {live.meetingLink && joinable && (
              <button className="btn primary" onClick={() => window.open(live.meetingLink!, '_blank', 'noopener')}>
                <ExternalLink size={13} /> Join Meeting
              </button>
            )}
            {/* Ended without a recorded completion? An authorized user can record
             * that it was actually conducted — persisted via the status API. */}
            {live.status === 'scheduled' && phase === 'missed' && (
              <button className="btn primary" onClick={() => actions.completeMeeting(live.id)}>
                <CheckCircle2 size={13} /> Record as Completed
              </button>
            )}
            <div className="right" style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
              <button className="btn ghost" onClick={() => router.push(`/meetings/minutes?focus=${minutes?.id ?? ''}`)} disabled={!minutes}>
                <FileText size={13} /> Minutes
              </button>
              <button className="btn ghost" onClick={startEdit}>
                <Pencil size={13} /> Edit / Reschedule
              </button>
              {live.status !== 'cancelled' && (
                <button className="btn ghost" onClick={() => setConfirm('cancel')}>
                  <Ban size={13} /> Cancel Meeting
                </button>
              )}
              <button className="btn danger" onClick={() => setConfirm('delete')}>
                <Trash2 size={13} /> Delete
              </button>
            </div>
          </>
        )
      }
    >
      {editing && form ? (
        <MeetingForm value={form} onChange={setForm} db={db} errors={errs} compact />
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="date-badge">
              <b>{fmtDateShort(live.date).split(' ')[0].toUpperCase()}</b>
              <span>{live.date.slice(-2)}</span>
              <small>{weekday(live.date).toUpperCase()}</small>
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 800 }}>{live.title}</div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{live.department}</div>
            </div>
            <span className={`bdg ${PHASE_BADGES[phase].cls}`}>
              {PHASE_BADGES[phase].label}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: 0 }}>
              <div className="drow">
                <span className="k"><CalendarDays size={13} /> Date</span>
                <span className="v">{fmtDate(live.date)}</span>
              </div>
              <div className="drow">
                <span className="k"><Clock size={13} /> Time</span>
                <span className="v">{fmtRange(live.startTime, live.endTime)} · {durationLabel(live.startTime, live.endTime)}</span>
              </div>
              <div className="drow">
                <span className="k"><MapPin size={13} /> Location</span>
                <span className="v">
                  {live.type === 'online' ? 'Online meeting' : room ? room.name : '—'}
                  {live.type === 'hybrid' && ' + online'}
                </span>
              </div>
              <div className="drow">
                <span className="k"><Users size={13} /> Organizer</span>
                <span className="v">{organizer?.name ?? '—'}</span>
              </div>
              <div className="drow">
                <span className="k"><FileText size={13} /> Minutes</span>
                <span className="v">{minutes ? 'Available' : 'Not recorded yet'}</span>
              </div>
              <div className="drow">
                <span className="k"><ListChecks size={13} /> Action Items</span>
                <span className="v">{actionItems.length}</span>
              </div>
              {live.attachments.length > 0 && (
                <div className="drow">
                  <span className="k">Attachments</span>
                  <span className="v">{live.attachments.map((a) => a.name).join(', ')}</span>
                </div>
              )}
              {live.description && (
                <div className="drow">
                  <span className="k">Description</span>
                  <span className="v" style={{ fontWeight: 500 }}>{live.description}</span>
                </div>
              )}
              {live.notes && (
                <div className="drow">
                  <span className="k">Notes</span>
                  <span className="v" style={{ fontWeight: 500 }}>{live.notes}</span>
                </div>
              )}
            </div>

            <div style={{ width: 230, display: 'flex', flexDirection: 'column', gap: 12, flex: 'none' }}>
              {live.meetingLink && <JoinCard meeting={live} onToast={toast} joinable={joinable} />}
              <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, marginBottom: 8 }}>Participants ({participants.length})</div>
                <FacePile ids={live.participantIds} employees={db.employees} max={5} />
                {/* ── Invitation Responses (Meeting Invitations feature) ──
                 * Per-attendee tracking from the MeetingInvitation rows in
                 * /api/meetings/state: official email, email delivery status
                 * (sent/failed/pending), RSVP response + response timestamp,
                 * plus admin retry / reminder actions. */}
                {(() => {
                  const invitations = (db.invitations || []).filter((i) => i.meetingId === live.id);
                  if (invitations.length === 0) return null;
                  const count = (s: string) => invitations.filter((i) => i.status === s).length;
                  const failedEmails = invitations.filter((i) => (i.emailStatus ?? 'pending') === 'failed');
                  const awaiting = invitations.filter((i) => i.status === 'invited');
                  const fmtStamp = (iso: string | null): string => {
                    if (!iso) return '—';
                    try {
                      return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
                    } catch {
                      return '—';
                    }
                  };
                  const deliveryBadge = (i: typeof invitations[number]) => {
                    const st = i.emailStatus ?? 'pending';
                    if (st === 'sent') return <span className="bdg green" title={i.emailSentAt ? `Delivered ${fmtStamp(i.emailSentAt)}` : 'Delivered'}>Sent</span>;
                    if (st === 'failed') return <span className="bdg red" title={i.emailError || 'Delivery failed'}>Failed</span>;
                    return <span className="bdg amber" title={i.emailError || 'No email provider configured — logged only'}>Pending</span>;
                  };
                  return (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
                        {count('accepted') > 0 && <span className="bdg green">{count('accepted')} accepted</span>}
                        {count('tentative') > 0 && <span className="bdg amber">{count('tentative')} tentative</span>}
                        {count('declined') > 0 && <span className="bdg red">{count('declined')} declined</span>}
                        {count('invited') > 0 && <span className="bdg blue">{count('invited')} awaiting reply</span>}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {participants.map((p) => {
                          const inv = invitations.find((i) => i.employeeId === p!.id);
                          if (!inv) return null;
                          const rsvp =
                            inv.status === 'accepted' ? { cls: 'green', label: 'Accepted' } :
                            inv.status === 'declined' ? { cls: 'red', label: 'Rejected' } :
                            inv.status === 'tentative' ? { cls: 'amber', label: 'Tentative' } :
                            { cls: 'blue', label: 'Pending Response' };
                          return (
                            <div key={p!.id} style={{ border: '1px solid #f0f3f8', borderRadius: 8, padding: '5px 7px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                                <Avatar e={p!} size={16} ring={false} />
                                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700 }}>{p!.name}</span>
                                <span className={`bdg ${rsvp.cls}`}>{rsvp.label}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 9, color: 'var(--muted)', marginTop: 3, paddingLeft: 22 }}>
                                <Mail size={9} style={{ flex: 'none' }} />
                                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p!.email || 'No official email on record'}>{p!.email || '— no email on record'}</span>
                                <span style={{ flex: 'none', display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 'auto' }}>
                                  {deliveryBadge(inv)}
                                  {(inv.emailStatus ?? 'pending') === 'failed' && (
                                    <button
                                      title="Retry this invitation email"
                                      onClick={() => actions.resendInvitations(live.id, 'resend', p!.id)}
                                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--faint)', display: 'flex', padding: 0 }}
                                    >
                                      <RotateCcw size={10} />
                                    </button>
                                  )}
                                </span>
                              </div>
                              <div style={{ fontSize: 8.5, color: 'var(--faint)', marginTop: 3, paddingLeft: 22 }}>
                                {inv.respondedAt ? `Responded ${fmtStamp(inv.respondedAt)}` : 'No response yet'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {live.status === 'scheduled' && (failedEmails.length > 0 || awaiting.length > 0) && (
                        <div style={{ display: 'flex', gap: 6, marginTop: 9, flexWrap: 'wrap' }}>
                          {failedEmails.length > 0 && (
                            <button className="btn ghost sm" style={{ padding: '3px 8px' }} onClick={() => actions.resendInvitations(live.id, 'resend')}>
                              <RotateCcw size={10} /> Resend failed ({failedEmails.length})
                            </button>
                          )}
                          {awaiting.length > 0 && (
                            <button className="btn ghost sm" style={{ padding: '3px 8px' }} onClick={() => actions.resendInvitations(live.id, 'reminder')}>
                              <BellRing size={10} /> Remind awaiting reply ({awaiting.length})
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {attendanceEditable && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {participants.map((p) => {
                      const rec = live.attendance.find((a) => a.employeeId === p!.id);
                      const status = rec?.status ?? (live.organizerId === p!.id ? 'attended' : 'pending');
                      return (
                        <div key={p!.id} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11 }}>
                          <Avatar e={p!} size={18} ring={false} />
                          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p!.name}</span>
                          {status === 'pending' ? (
                            <button className="btn soft sm" style={{ padding: '3px 8px' }} onClick={() => actions.setAttendance(live.id, p!.id, 'attended')}>
                              Present
                            </button>
                          ) : (
                            <span className={`bdg ${status === 'attended' ? 'green' : 'red'}`}>{status === 'attended' ? 'Attended' : 'Missed'}</span>
                          )}
                          {status === 'attended' && (
                            <button
                              title="Mark as missed"
                              onClick={() => actions.setAttendance(live.id, p!.id, 'missed')}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--faint)', display: 'flex' }}
                            >
                              <XCircle size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    <p style={{ fontSize: 9, color: 'var(--faint)', marginTop: 4 }}>Attendance feeds the Meeting Insights chart.</p>
                  </div>
                )}
              </div>
              {minutes && (
                <button className="btn ghost sm" onClick={() => router.push(`/meetings/minutes?focus=${minutes.id}`)}>
                  <FileText size={12} /> View Minutes
                </button>
              )}
              {live.status === 'completed' && (
                <button className="btn ghost sm" onClick={() => actions.reopenMeeting(live.id)}>
                  <RotateCcw size={12} /> Reopen as scheduled
                </button>
              )}
            </div>
          </div>

          {confirm && (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: 13 }}>
              <b style={{ fontSize: 12.5, color: '#b91c1c' }}>
                {confirm === 'cancel' ? 'Cancel this meeting?' : 'Delete this meeting permanently?'}
              </b>
              <p style={{ fontSize: 11, color: '#7f1d1d', margin: '5px 0 10px' }}>
                {confirm === 'cancel'
                  ? 'The meeting will be marked as cancelled. It stays in the records but no longer counts as upcoming.'
                  : 'The meeting, its minutes and action-item links will be removed. This cannot be undone.'}
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn danger sm"
                  onClick={() => {
                    if (confirm === 'cancel') actions.cancelMeeting(live.id);
                    else {
                      actions.deleteMeeting(live.id);
                      onClose();
                      return;
                    }
                    setConfirm(null);
                  }}
                >
                  {confirm === 'cancel' ? 'Yes, cancel meeting' : 'Yes, delete'}
                </button>
                <button className="btn ghost sm" onClick={() => setConfirm(null)}>
                  Keep it
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
