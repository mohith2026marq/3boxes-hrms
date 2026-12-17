'use client';
/* =========================================================================
 * MeetingDetailModal — the employee's read-only detail dialog for a meeting
 * they are invited to. NO edit / cancel / delete / attendance controls: those
 * belong to the admin module. The employee's own RSVP controls appear here;
 * downloads use the authorization-checked attachment endpoint.
 * ======================================================================= */
import React from 'react';
import { CalendarDays, Clock, MapPin, Users, Link2, ExternalLink, Copy, FileText } from 'lucide-react';
import type { Meeting } from '@/lib/meetings/types';
import { meetingPhase, canJoinNow, PHASE_BADGES } from '@/lib/meetings/status';
import { fmtDate, fmtRange, durationLabel, fmtDateShort, weekday, meetingLocation } from '@/lib/meetings/utils';
import { downloadBlob, fmtBytes, extKind } from '@/lib/meetings/utils';
import { useMyMeetings } from './MyDataProvider';
import RsvpControls from './RsvpControls';
import { Avatar, FacePile, Modal } from './ui';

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

export default function MeetingDetailModal({ meeting, onClose }: { meeting: Meeting | null; onClose: () => void }) {
  const { db, now, toast, actions } = useMyMeetings();
  if (!meeting || !db) return null;
  const live = (db.meetings || []).find((m) => m.id === meeting.id); // always reflect latest data
  if (!live) return null;
  const room = (db.rooms || []).find((r) => r.id === live.roomId);
  const myInvitation = (db.invitations || []).find((i) => i.meetingId === live.id && i.employeeId === db.currentUserId);
  const organizer = (db.employees || []).find((e) => e.id === live.organizerId);
  const phase = meetingPhase(live, now);
  const minutes = (db.minutesList || []).find((x) => x.meetingId === live.id);

  const download = async (att: { id?: string; name: string; url?: string }) => {
    try {
      const blob = await actions.getAttachmentBlob(att as never);
      downloadBlob(att.name, blob);
    } catch {
      toast('You are not authorized to download this attachment.', 'error');
    }
  };

  return (
    <Modal
      title={live.title}
      icon={
        <span className="tile sm blue">
          <CalendarDays size={13} />
        </span>
      }
      onClose={onClose}
      wide
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* meta row */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div className="blk" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="date-badge" style={{ width: 40, height: 40 }}>
              <b style={{ fontSize: 6.5 }}>{fmtDateShort(live.date).split(' ')[0].toUpperCase()}</b>
              <span style={{ fontSize: 13 }}>{live.date.slice(-2)}</span>
              <small style={{ fontSize: 5.5 }}>{weekday(live.date).toUpperCase()}</small>
            </span>
            <div>
              <div style={{ fontWeight: 800, fontSize: 11.5 }}>{fmtDate(live.date)}</div>
              <div style={{ fontSize: 10, color: 'var(--muted)' }}>{fmtRange(live.startTime, live.endTime)} · {durationLabel(live.startTime, live.endTime)}</div>
            </div>
          </div>
          <div className="blk">
            <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em' }}>TYPE</div>
            <span className={`bdg ${live.type === 'online' ? 'violet' : live.type === 'hybrid' ? 'amber' : 'green'}`}>
              {live.type === 'online' ? 'Online' : live.type === 'in-person' ? 'In Person' : 'Hybrid'}
            </span>
          </div>
          <div className="blk">
            <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em' }}>STATUS</div>
            <span className={`bdg ${PHASE_BADGES[phase].cls}`}>{PHASE_BADGES[phase].label}</span>
          </div>
          <div className="blk">
            <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em' }}>MY RESPONSE</div>
            {myInvitation ? <RsvpControls meetingId={live.id} current={myInvitation.status} compact /> : <span className="bdg slate">—</span>}
          </div>
        </div>

        {/* organizer + participants */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)', gap: 10 }}>
          <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10 }}>
            <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>ORGANIZER</div>
            {organizer ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Avatar e={organizer} size={26} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 11 }}>{organizer.name}</div>
                  <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>{organizer.role}</div>
                </div>
              </div>
            ) : (
              <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>Administrator</span>
            )}
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>PARTICIPANTS ({live.participantIds.length})</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <FacePile ids={live.participantIds} employees={db.employees || []} max={8} />
              </div>
            </div>
          </div>
          <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10 }}>
            <div style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 11, marginBottom: 6 }}>
              <MapPin size={13} style={{ stroke: 'var(--faint)' }} />
              <b>{meetingLocation(live, room?.name)}</b>
            </div>
            <div style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 10.5, color: 'var(--muted)' }}>
              <Clock size={12} />
              <span>{fmtDate(live.date)} · {fmtRange(live.startTime, live.endTime)}</span>
            </div>
            {live.department && (
              <div style={{ marginTop: 7, fontSize: 10 }}>
                <span className="bdg blue">{live.department}</span>
              </div>
            )}
            {live.meetingLink && canJoinNow(live, now) && (
              <div style={{ marginTop: 10 }}>
                <JoinCard meeting={live} onToast={toast} joinable={canJoinNow(live, now)} />
              </div>
            )}
            {live.meetingLink && !canJoinNow(live, now) && (
              <div style={{ marginTop: 10 }}>
                <JoinCard meeting={live} onToast={toast} joinable={false} />
              </div>
            )}
          </div>
        </div>

        {/* description / agenda */}
        {(live.description || live.agenda) && (
          <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10 }}>
            <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 5 }}>ABOUT THIS MEETING</div>
            <p style={{ fontSize: 11, color: 'var(--ink)', whiteSpace: 'pre-wrap' }}>{live.description || live.agenda}</p>
          </div>
        )}

        {/* attachments (download authorization enforced server-side) */}
        {live.attachments.length > 0 && (
          <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10 }}>
            <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>ATTACHMENTS</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {live.attachments.map((att, i) => (
                <button
                  key={`${att.name}-${i}`}
                  className="btn ghost sm"
                  onClick={() => download(att)}
                  title="Download (authorized for participants)"
                >
                  <FileText size={11} /> {att.name} {att.size ? `· ${att.size}` : ''} {att.id ? '· download' : ''}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* minutes of this meeting (read-only for the employee) */}
        {minutes && (
          <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10, background: 'var(--green-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, fontWeight: 700, color: 'var(--green-deep)' }}>
              <FileText size={13} /> Minutes published
            </div>
            <p style={{ fontSize: 10.5, marginTop: 6, color: 'var(--ink)' }}>{minutes.summary}</p>
            <div style={{ fontSize: 9.5, color: 'var(--muted)', marginTop: 6 }}>
              Full details are on the <b>Meeting Minutes</b> screen.
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9.5, color: 'var(--faint)' }}>
          <Users size={10} /> Read-only view — meetings are managed by your administrator.
        </div>
      </div>
    </Modal>
  );
}
