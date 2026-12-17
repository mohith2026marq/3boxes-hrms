'use client';
/* =========================================================================
 * /my-meetings/actions — MY action items only: update the status of items
 * assigned to me (Pending / In Progress / Completed) and append progress
 * notes. Other employees' items never appear here and the API rejects any
 * attempt to touch them (server-enforced ownership).
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { ListChecks, ChevronRight, MessageSquarePlus, Clock, X } from 'lucide-react';
import type { ActionStatus } from '@/lib/meetings/types';
import { isOverdue, fmtDate } from '@/lib/meetings/utils';
import { dueSoonest } from '@/lib/meetings/utils';
import PageBanner from '@/components/meetings/PageBanner';
import { useMyMeetings } from '@/components/my-meetings/MyDataProvider';
import { Modal, PriorityBadge, StatusBadge } from '@/components/my-meetings/ui';

const STATUS_FLOW: { key: ActionStatus; label: string }[] = [
  { key: 'pending', label: 'Pending' },
  { key: 'in-progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
];

export default function MyActionItemsPage() {
  const { db, now, loading, actions, toast } = useMyMeetings();
  const [filter, setFilter] = useState<'all' | 'pending' | 'in-progress' | 'completed'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);

  const items = useMemo(() => {
    if (!db) return [];
    const list = [...(db.actionItems || [])];
    return list.filter((a) => (filter === 'all' ? true : a.status === filter)).sort(dueSoonest);
  }, [db, filter]);

  const openItem = (db?.actionItems || []).find((a) => a.id === open);
  const openMeeting = openItem?.meetingId ? (db?.meetings || []).find((m) => m.id === openItem.meetingId) : undefined;

  if (loading && !db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading action items…</div>;
  if (!db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Could not load action items.</div>;

  const setStatus = async (id: string, status: ActionStatus) => {
    await actions.setMyActionStatus(id, status);
  };

  const addNote = async (id: string) => {
    const note = noteText.trim();
    if (!note) {
      toast('Write a progress note first.', 'info');
      return;
    }
    setNoteBusy(true);
    try {
      const out = await actions.addProgressNote(id, note);
      if (out) setNoteText('');
    } finally {
      setNoteBusy(false);
    }
  };

  return (
    <>
      <PageBanner
        icon={<ListChecks size={22} />}
        title="My Action Items"
        subtitle="Track the action items assigned to you — update status and log progress."
      />

      <div className="card" style={{ padding: 13, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="seg">
          {(['all', 'pending', 'in-progress', 'completed'] as const).map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? `All (${(db.actionItems || []).length})` : f === 'pending' ? 'Pending' : f === 'in-progress' ? 'In Progress' : 'Completed'}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <span className="hint">
          {(db.actionItems || []).filter((a) => a.status !== 'completed' && isOverdue(a.dueDate, a.status)).length} overdue ·{' '}
          {(db.actionItems || []).filter((a) => a.status === 'completed').length} completed
        </span>
      </div>

      <div className="card">
        <div className="card-head">
          <span className="tile sm orange">
            <ListChecks size={13} />
          </span>
          <h3>Assigned To Me ({items.length})</h3>
        </div>
        {items.length === 0 && <div className="empty">No action items in this view.</div>}
        {items.map((a) => {
          const meeting = (db.meetings || []).find((m) => m.id === a.meetingId);
          const overdue = isOverdue(a.dueDate, a.status);
          return (
            <div className="list-row" key={a.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(a.id)}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="meet-title" style={{ fontSize: 11.5 }}>{a.title}</div>
                <div className="t-sub" style={{ whiteSpace: 'normal' }}>
                  {meeting ? `From meeting: ${meeting.title} · ` : ''}
                  Due {fmtDate(a.dueDate)} · {a.priority} priority · {a.progressNotes.length} note{a.progressNotes.length === 1 ? '' : 's'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 4, flex: 'none', alignItems: 'center' }}>
                {overdue && <span className="bdg red">Overdue</span>}
                <PriorityBadge p={a.priority} />
                <StatusBadge s={a.status} />
              </div>
              <div className="seg" style={{ flex: 'none' }} onClick={(e) => e.stopPropagation()}>
                {STATUS_FLOW.map((s) => (
                  <button key={s.key} className={a.status === s.key ? 'on' : ''} onClick={() => setStatus(a.id, s.key)} title={`Mark as ${s.label}`}>
                    {s.label}
                  </button>
                ))}
              </div>
              <button className="btn-details" onClick={(e) => { e.stopPropagation(); setOpen(a.id); }}>
                Details <ChevronRight size={9} />
              </button>
            </div>
          );
        })}
        <div style={{ padding: '6px 12px 10px', fontSize: 9.5, color: 'var(--faint)' }}>
          Only the action items assigned to you are listed — you cannot view or change other employees' items.
        </div>
      </div>

      {openItem && (
        <Modal
          title={openItem.title}
          icon={
            <span className="tile sm orange">
              <ListChecks size={13} />
            </span>
          }
          onClose={() => {
            setOpen(null);
            setNoteText('');
          }}
          wide
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}>
              <PriorityBadge p={openItem.priority} />
              <StatusBadge s={openItem.status} />
              {isOverdue(openItem.dueDate, openItem.status) && <span className="bdg red">Overdue</span>}
              <span className="hint" style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                <Clock size={10} /> Due {fmtDate(openItem.dueDate)}
              </span>
            </div>

            {openMeeting && (
              <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10, fontSize: 10.5 }}>
                From meeting: <b>{openMeeting.title}</b> · {fmtDate(openMeeting.date)} · {openMeeting.startTime}–{openMeeting.endTime}
              </div>
            )}

            {openItem.description && (
              <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10 }}>
                <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 5 }}>DESCRIPTION</div>
                <p style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>{openItem.description}</p>
              </div>
            )}

            <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10 }}>
              <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 7 }}>UPDATE STATUS</div>
              <div className="seg">
                {STATUS_FLOW.map((s) => (
                  <button key={s.key} className={openItem.status === s.key ? 'on' : ''} onClick={() => setStatus(openItem.id, s.key)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="blk" style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10 }}>
              <div style={{ fontSize: 9, color: 'var(--faint)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>PROGRESS NOTES</div>
              {openItem.progressNotes.length === 0 && <div className="empty" style={{ padding: 8 }}>No progress notes yet — add the first update below.</div>}
              {openItem.progressNotes.map((n, i) => (
                <div key={i} style={{ padding: '6px 0', borderBottom: i < openItem.progressNotes.length - 1 ? '1px dashed var(--border)' : 'none' }}>
                  <div style={{ fontSize: 10, color: 'var(--muted)' }}>{fmtDate(n.at.slice(0, 10))}</div>
                  <div style={{ fontSize: 11, marginTop: 2 }}>{n.note}</div>
                </div>
              ))}
              <div style={{ display: 'flex', gap: 7, marginTop: 9, alignItems: 'flex-start' }}>
                <div className="inp" style={{ flex: 1 }}>
                  <MessageSquarePlus size={13} />
                  <input
                    placeholder="Add a progress update…"
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') addNote(openItem.id);
                      if (e.key === 'Escape') setNoteText('');
                    }}
                    maxLength={1000}
                  />
                </div>
                <button className="btn soft sm" disabled={noteBusy} onClick={() => addNote(openItem.id)}>
                  {noteBusy ? 'Adding…' : 'Add note'}
                </button>
                {noteText && (
                  <button className="btn ghost sm" onClick={() => setNoteText('')} title="Clear">
                    <X size={11} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}
      <div style={{ display: 'none' }} data-now={now.date} />
    </>
  );
}
