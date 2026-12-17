'use client';
/* =========================================================================
 * /my-meetings/minutes — Meeting Minutes the employee is authorized to see
 * (minutes of meetings they participate in), with search, the summary, key
 * points, decisions and participant-only attachment downloads.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { FileText, Search, ChevronRight, Download, CalendarDays } from 'lucide-react';
import { fmtDate } from '@/lib/meetings/utils';
import { downloadBlob } from '@/lib/meetings/utils';
import PageBanner from '@/components/meetings/PageBanner';
import { useMyMeetings } from '@/components/my-meetings/MyDataProvider';
import { Modal } from '@/components/my-meetings/ui';

export default function MeetingMinutesPage() {
  const { db, loading, actions, toast } = useMyMeetings();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    if (!db) return [];
    const list = [...(db.minutesList || [])];
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      return list.filter(
        (x) =>
          x.summary.toLowerCase().includes(needle) ||
          x.keyPoints.some((k) => k.toLowerCase().includes(needle)) ||
          x.decisions.some((d) => d.toLowerCase().includes(needle)) ||
          (db.meetings.find((m) => m.id === x.meetingId)?.title || '').toLowerCase().includes(needle)
      );
    }
    return list;
  }, [db, q]);

  const download = async (att: { id?: string; name: string; url?: string }) => {
    try {
      const blob = await actions.getAttachmentBlob(att as never);
      downloadBlob(att.name, blob);
    } catch {
      toast('You are not authorized to download this attachment.', 'error');
    }
  };

  if (loading && !db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading minutes…</div>;
  if (!db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Could not load minutes.</div>;

  const openMinutes = (db.minutesList || []).find((x) => x.id === open);
  const openMeeting = openMinutes ? (db.meetings || []).find((m) => m.id === openMinutes.meetingId) : undefined;

  return (
    <>
      <PageBanner
        icon={<FileText size={22} />}
        title="Meeting Minutes"
        subtitle="Minutes of the meetings you attend — discussions, decisions and files."
      />

      <div className="card" style={{ padding: 13 }}>
        <div className="fbar">
          <div className="inp" style={{ flex: '1 1 260px' }}>
            <Search size={14} />
            <input placeholder="Search minutes, key points, decisions…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <span className="hint">{rows.length} minute{rows.length === 1 ? '' : 's'} available to you</span>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <span className="tile sm blue">
            <FileText size={13} />
          </span>
          <h3>Minutes ({rows.length})</h3>
        </div>
        {rows.length === 0 && <div className="empty">No minutes match your search — minutes appear here after the administrator publishes them.</div>}
        {rows.map((x) => {
          const meeting = (db.meetings || []).find((m) => m.id === x.meetingId);
          return (
            <div className="list-row" key={x.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(x.id)}>
              <span className="tile sm purple">
                <FileText size={13} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="meet-title" style={{ fontSize: 11.5 }}>{meeting?.title || 'Meeting minutes'}</div>
                <div className="t-sub" style={{ whiteSpace: 'normal' }}>{x.summary.slice(0, 140)}{x.summary.length > 140 ? '…' : ''}</div>
                <div className="t-sub" style={{ marginTop: 2 }}>
                  {meeting ? `${fmtDate(meeting.date)} · ` : ''}published {fmtDate(x.createdAt.slice(0, 10))} · {x.keyPoints.length} key point{x.keyPoints.length === 1 ? '' : 's'} · {x.decisions.length} decision{x.decisions.length === 1 ? '' : 's'}
                </div>
              </div>
              <button className="btn-details" onClick={(e) => { e.stopPropagation(); setOpen(x.id); }}>
                View <ChevronRight size={9} />
              </button>
            </div>
          );
        })}
      </div>

      {openMinutes && (
        <Modal
          title={openMeeting?.title || 'Meeting minutes'}
          icon={
            <span className="tile sm purple">
              <FileText size={13} />
            </span>
          }
          onClose={() => setOpen(null)}
          wide
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            {openMeeting && (
              <div style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 10.5, color: 'var(--muted)' }}>
                <CalendarDays size={12} />
                {fmtDate(openMeeting.date)} · {openMeeting.startTime}–{openMeeting.endTime}
              </div>
            )}
            <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 11 }}>
              <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 5 }}>SUMMARY</div>
              <p style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>{openMinutes.summary}</p>
            </div>
            {openMinutes.keyPoints.length > 0 && (
              <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 11 }}>
                <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>KEY POINTS</div>
                <ul style={{ paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {openMinutes.keyPoints.map((k, i) => (
                    <li key={i} style={{ fontSize: 11 }}>{k}</li>
                  ))}
                </ul>
              </div>
            )}
            {openMinutes.decisions.length > 0 && (
              <div className="blk" style={{ borderRadius: 10, border: '1px solid #b5ecd0', padding: 11, background: 'var(--green-soft)' }}>
                <div style={{ fontSize: 9, color: 'var(--green-deep)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>DECISIONS</div>
                <ul style={{ paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {openMinutes.decisions.map((d, i) => (
                    <li key={i} style={{ fontSize: 11 }}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
            {openMinutes.attachments.length > 0 && (
              <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 11 }}>
                <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>ATTACHMENTS</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {openMinutes.attachments.map((att, i) => (
                    <button key={`${att.name}-${i}`} className="btn ghost sm" onClick={() => download(att)}>
                      <Download size={11} /> {att.name} {att.size ? `· ${att.size}` : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div style={{ fontSize: 9.5, color: 'var(--faint)' }}>Read-only view — minutes are published by the meeting organizer.</div>
          </div>
        </Modal>
      )}
    </>
  );
}
