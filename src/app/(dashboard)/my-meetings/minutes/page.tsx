'use client';
/* =========================================================================
 * /my-meetings/minutes — Employee-Side Meeting Minutes:
 *   • view the minutes of meetings the employee is authorized to access
 *     (their own submissions, colleagues' submissions and the official
 *     minutes published by the organizer/admin),
 *   • ADD their own minutes (Select Meeting → Summary, Key Discussion
 *     Points, Decisions Taken, Action Items, Attachments),
 *   • EDIT / DELETE only their OWN submissions — the buttons are hidden
 *     for other people's records, but the real enforcement is server-side
 *     on /api/meetings/my/minutes/{id} (ownership re-verified per call).
 * Multiple employees can each submit independently for the SAME meeting —
 * every submission is stored as its own record and becomes visible on the
 * Admin Meeting Minutes page through the same table.
 * ======================================================================= */
import React, { useMemo, useRef, useState } from 'react';
import { FileText, Search, ChevronRight, Download, CalendarDays, Plus, Pencil, Trash2, User, Paperclip, ListChecks, CheckCircle2, Clock } from 'lucide-react';
import { fmtDate } from '@/lib/meetings/utils';
import { downloadBlob } from '@/lib/meetings/utils';
import type { Attachment, Meeting, Minutes } from '@/lib/meetings/types';
import PageBanner from '@/components/meetings/PageBanner';
import { useMyMeetings, type MyMinutesInput } from '@/components/my-meetings/MyDataProvider';
import { Modal } from '@/components/my-meetings/ui';

/* ───────────────────────── dynamic list editor ───────────────────────── */

function ListEditor({
  label,
  rows,
  onChange,
  placeholder,
  numbered,
}: {
  label: string;
  rows: string[];
  onChange: (rows: string[]) => void;
  placeholder: string;
  numbered: boolean;
}) {
  const setRow = (i: number, v: string) => onChange(rows.map((r, j) => (j === i ? v : r)));
  const delRow = (i: number) => onChange(rows.filter((_, j) => j !== i));
  return (
    <div className="my-field">
      <label>{label}</label>
      <div className="my-list-rows">
        {rows.map((r, i) => (
          <div className="my-list-row" key={i}>
            {numbered && <span className="my-row-n">{i + 1}</span>}
            <div className="inp" style={{ height: 34 }}>
              <input
                value={r}
                placeholder={placeholder}
                onChange={(e) => setRow(i, e.target.value)}
              />
            </div>
            <button type="button" className="my-row-x" onClick={() => delRow(i)} aria-label={`Remove ${label} row`}>
              <Trash2 size={12} />
            </button>
          </div>
        ))}
        <button type="button" className="my-add-line" onClick={() => onChange([...rows, ''])}>
          <Plus size={11} /> Add {label.replace(/s$/, '')}
        </button>
      </div>
    </div>
  );
}

/* ───────────────────────── add / edit form modal ───────────────────────── */

function MinutesEditor({
  mode,
  minutes,
  meetings,
  onClose,
}: {
  mode: 'create' | 'edit';
  minutes?: Minutes;
  meetings: Meeting[];
  onClose: () => void;
}) {
  const { actions, db, toast } = useMyMeetings();
  const fileRef = useRef<HTMLInputElement>(null);

  const [meetingId, setMeetingId] = useState(minutes?.meetingId ?? '');
  const [summary, setSummary] = useState(minutes?.summary ?? '');
  const [keyPoints, setKeyPoints] = useState<string[]>(minutes?.keyPoints?.length ? [...minutes.keyPoints] : ['']);
  const [decisions, setDecisions] = useState<string[]>(minutes?.decisions?.length ? [...minutes.decisions] : ['']);
  const [actionItems, setActionItems] = useState<string[]>(minutes?.actionItems?.length ? [...minutes.actionItems] : ['']);
  const [attachments, setAttachments] = useState<Attachment[]>(minutes?.attachments ? [...minutes.attachments] : []);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [removedAttachments, setRemovedAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);

  const chosen = meetings.find((m) => m.id === meetingId);
  const sortedMeetings = useMemo(
    () => [...meetings].sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime)),
    [meetings]
  );

  const tidy = (rows: string[]) => rows.map((r) => r.trim()).filter(Boolean);

  const input = (): MyMinutesInput => ({
    meetingId,
    summary: summary.trim(),
    keyPoints: tidy(keyPoints),
    decisions: tidy(decisions),
    actionItems: tidy(actionItems),
    attachments,
  });

  const save = async () => {
    if (!meetingId) {
      await actions.createMyMinutes(input()); // toasts the server's validation error
      return;
    }
    if (!summary.trim()) {
      toast('A meeting summary is required before submitting.', 'error');
      return;
    }
    setBusy(true);
    try {
      /* 1 — persist the text fields (create or update). */
      let targetId = minutes?.id ?? '';
      if (mode === 'create') {
        const created = await actions.createMyMinutes(input());
        if (!created) return;
        targetId = created.id;
      } else {
        const updated = await actions.updateMyMinutes(targetId, input());
        if (!updated) return;
      }

      /* 2 — upload newly selected files against the owned minutes record. */
      const uploaded: Attachment[] = [];
      for (const f of pendingFiles) {
        const att = await actions.uploadMinutesAttachment(f, targetId, meetingId);
        if (att) uploaded.push(att);
      }

      /* 3 — persist the merged attachment metadata on the record. */
      if (uploaded.length > 0) {
        await actions.updateMyMinutes(targetId, { ...input(), attachments: [...attachments, ...uploaded] });
      }

      /* 4 — remove files the employee took off the list. */
      for (const att of removedAttachments) {
        await actions.deleteMinutesAttachment(att);
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={mode === 'create' ? 'Add Meeting Minutes' : 'Edit Meeting Minutes'}
      icon={
        <span className="tile sm blue">
          <FileText size={13} />
        </span>
      }
      onClose={onClose}
      wide
      foot={
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, justifyContent: 'flex-end', width: '100%' }}>
          <span style={{ fontSize: 9.5, color: 'var(--faint)', marginRight: 'auto' }}>
            Saved as your own submission — visible to the administrator under the same meeting.
          </span>
          <button className="btn ghost sm" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn primary sm" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : mode === 'create' ? 'Submit Minutes' : 'Save Changes'}
          </button>
        </div>
      }
    >
      <div className="my-form">
        <div className="my-field">
          <label>
            Select Meeting <span className="req">*</span>
          </label>
          {mode === 'create' ? (
            <div className="inp">
              <CalendarDays size={14} />
              <select value={meetingId} onChange={(e) => setMeetingId(e.target.value)}>
                <option value="">Choose a meeting you attend…</option>
                {sortedMeetings.map((m) => (
                  <option key={m.id} value={m.id}>
                    {fmtDate(m.date)} · {m.startTime} — {m.title}
                    {m.status === 'completed' ? ' (completed)' : m.status === 'cancelled' ? ' (cancelled)' : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="inp" style={{ cursor: 'default' }}>
              <CalendarDays size={14} />
              <span style={{ color: 'var(--ink)', fontWeight: 600 }}>
                {chosen ? `${fmtDate(chosen.date)} · ${chosen.title}` : 'Meeting'}
              </span>
            </div>
          )}
          {chosen && (
            <div className="t-sub" style={{ padding: '0 2px' }}>
              {chosen.startTime}–{chosen.endTime} · {chosen.participantIds.length + 1} participants
            </div>
          )}
        </div>

        <div className="my-field">
          <label>
            Meeting Summary / Description <span className="req">*</span>
          </label>
          <textarea
            className="inp"
            rows={4}
            placeholder="What was discussed in this meeting?"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            style={{ height: 'auto', padding: '9px 10px', alignItems: 'flex-start', display: 'flex' }}
          />
        </div>

        <ListEditor label="Key Discussion Points" rows={keyPoints} onChange={setKeyPoints} placeholder="A discussion point…" numbered />
        <ListEditor label="Decisions Taken" rows={decisions} onChange={setDecisions} placeholder="A decision made in the meeting…" numbered />
        <ListEditor label="Action Items (optional)" rows={actionItems} onChange={setActionItems} placeholder="A follow-up task…" numbered />

        <div className="my-field">
          <label>Attachments</label>
          <div className="my-att-list">
            {attachments.map((att, i) => (
              <div className="my-att" key={att.id ?? `att-${i}`}>
                <Paperclip size={12} style={{ stroke: 'var(--faint)' }} />
                <span className="nm">{att.name}</span>
                <span className="sz">{att.size}</span>
                <button
                  type="button"
                  className="rm"
                  aria-label="Remove attachment"
                  onClick={() => {
                    setAttachments((a) => a.filter((_, j) => j !== i));
                    if (att.id) setRemovedAttachments((r) => [...r, att]);
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {pendingFiles.map((f, i) => (
              <div className="my-att" key={`pf-${i}`}>
                <Paperclip size={12} style={{ stroke: 'var(--faint)' }} />
                <span className="nm">{f.name}</span>
                <span className="sz">{f.size < 1024 ? `${f.size} B` : `${(f.size / 1024).toFixed(1)} KB`}</span>
                <button
                  type="button"
                  className="rm"
                  aria-label="Remove pending file"
                  onClick={() => setPendingFiles((p) => p.filter((_, j) => j !== i))}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            <label className="my-att-add" style={{ cursor: 'pointer' }}>
              <Paperclip size={11} /> Attach files
              <input
                ref={fileRef}
                type="file"
                multiple
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  setPendingFiles((p) => [...p, ...files]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        <div style={{ fontSize: 9.5, color: 'var(--faint)', display: 'flex', alignItems: 'flex-start', gap: 6 }}>
          <User size={12} style={{ stroke: 'var(--faint)', flex: 'none', marginTop: 1 }} />
          <span>
            Your submission is stamped with your name, employee ID and the submission date, and is stored independently —
            colleagues&apos; and administrators&apos; minutes for the same meeting are never overwritten.
          </span>
        </div>
      </div>
      <div style={{ display: 'none' }}>{db ? '' : ''}</div>
    </Modal>
  );
}

/* ───────────────────────────── the page ───────────────────────────── */

export default function MeetingMinutesPage() {
  const { db, loading, actions, toast } = useMyMeetings();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ mode: 'create' | 'edit'; minutes?: Minutes } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Minutes | null>(null);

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
          (x.employeeName || '').toLowerCase().includes(needle) ||
          (db.meetings.find((m) => m.id === x.meetingId)?.title || '').toLowerCase().includes(needle)
      );
    }
    return list;
  }, [db, q]);

  const myMeetings = useMemo(() => {
    if (!db) return [];
    return (db.meetings || []).filter((m) => m.status !== 'cancelled');
  }, [db]);

  const download = async (att: { id?: string; name: string; url?: string }) => {
    try {
      const blob = await actions.getAttachmentBlob(att as never);
      downloadBlob(att.name, blob);
    } catch {
      toast('You are not authorized to download this attachment.', 'error');
    }
  };

  const del = async (m: Minutes) => {
    const ok = await actions.deleteMyMinutes(m.id);
    if (ok) {
      setConfirmDelete(null);
      setOpen(null);
    }
  };

  if (loading && !db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading minutes…</div>;
  if (!db) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Could not load minutes.</div>;

  const openMinutes = (db.minutesList || []).find((x) => x.id === open);
  const openMeeting = openMinutes ? (db.meetings || []).find((m) => m.id === openMinutes.meetingId) : undefined;
  const isMine = (x: Minutes) => Boolean(x.employeeId) && x.employeeId === db.currentUserId;
  const authorLabel = (x: Minutes) => (isMine(x) ? 'Your submission' : x.employeeId ? x.employeeName || 'Colleague' : 'Published minutes');

  return (
    <>
      <PageBanner
        icon={<FileText size={22} />}
        title="Meeting Minutes"
        subtitle="Minutes of the meetings you attend — your submissions, colleagues' minutes and published files."
      />

      <div className="card" style={{ padding: 13 }}>
        <div className="fbar my-min-addbar">
          <div className="inp" style={{ flex: '1 1 260px' }}>
            <Search size={14} />
            <input placeholder="Search minutes, key points, decisions…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <span className="hint">{rows.length} minute{rows.length === 1 ? '' : 's'} available to you</span>
          <span className="spacer" />
          <button className="btn primary sm" onClick={() => setEditor({ mode: 'create' })}>
            <Plus size={13} /> Add Meeting Minutes
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <span className="tile sm purple">
            <FileText size={13} />
          </span>
          <h3>Minutes ({rows.length})</h3>
        </div>
        {rows.length === 0 && (
          <div className="empty">
            No minutes match your search — add your own with “Add Meeting Minutes”, or minutes appear here once published.
          </div>
        )}
        {rows.map((x) => {
          const meeting = (db.meetings || []).find((m) => m.id === x.meetingId);
          return (
            <div className="list-row" key={x.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(x.id)}>
              <span className={`tile sm ${isMine(x) ? 'green' : 'purple'}`}>
                <FileText size={13} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="meet-title" style={{ fontSize: 11.5 }}>{meeting?.title || 'Meeting minutes'}</div>
                <div className="t-sub" style={{ whiteSpace: 'normal' }}>{x.summary.slice(0, 140)}{x.summary.length > 140 ? '…' : ''}</div>
                <div className="t-sub" style={{ marginTop: 2, display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                  <span className="my-min-author">
                    <User size={10} /> {authorLabel(x)}
                  </span>
                  · submitted {fmtDate(x.createdAt.slice(0, 10))}
                  {meeting ? ` · meeting ${fmtDate(meeting.date)}` : ''}
                  {' '}· {x.keyPoints.length} key point{x.keyPoints.length === 1 ? '' : 's'} · {x.decisions.length} decision{x.decisions.length === 1 ? '' : 's'}
                </div>
              </div>
              {isMine(x) && (
                <>
                  <button
                    className="btn-details"
                    onClick={(e) => { e.stopPropagation(); setEditor({ mode: 'edit', minutes: x }); }}
                    title="Edit your submission"
                  >
                    <Pencil size={9} /> Edit
                  </button>
                  <button
                    className="btn-details"
                    style={{ color: 'var(--red)', borderColor: '#fecaca' }}
                    onClick={(e) => { e.stopPropagation(); setConfirmDelete(x); }}
                    title="Delete your submission"
                  >
                    <Trash2 size={9} /> Delete
                  </button>
                </>
              )}
              <button className="btn-details" onClick={(e) => { e.stopPropagation(); setOpen(x.id); }}>
                View <ChevronRight size={9} />
              </button>
            </div>
          );
        })}
      </div>

      {/* ── detail modal ── */}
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
          foot={
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%' }}>
              <span style={{ fontSize: 9.5, color: 'var(--faint)', marginRight: 'auto' }}>
                {isMine(openMinutes)
                  ? 'Your submission — you can edit or delete it.'
                  : `${authorLabel(openMinutes)}${openMinutes.employeeId ? ` (${openMinutes.employeeName || 'colleague'})` : ''} — read-only.`}
              </span>
              {isMine(openMinutes) && (
                <>
                  <button className="btn ghost sm" onClick={() => { setOpen(null); setEditor({ mode: 'edit', minutes: openMinutes }); }}>
                    <Pencil size={12} /> Edit
                  </button>
                  <button className="btn danger sm" onClick={() => setConfirmDelete(openMinutes)}>
                    <Trash2 size={12} /> Delete
                  </button>
                </>
              )}
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            {openMeeting && (
              <div style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 10.5, color: 'var(--muted)' }}>
                <CalendarDays size={12} />
                {fmtDate(openMeeting.date)} · {openMeeting.startTime}–{openMeeting.endTime}
              </div>
            )}
            <div style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 10.5, color: 'var(--muted)' }}>
              <User size={12} /> {authorLabel(openMinutes)}
              <span style={{ color: 'var(--faint)' }}>·</span>
              <Clock size={11} /> submitted {fmtDate(openMinutes.createdAt.slice(0, 10))}
            </div>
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
            {(openMinutes.actionItems || []).length > 0 && (
              <div className="blk" style={{ borderRadius: 10, border: '1px solid #c9dcfb', padding: 11, background: 'var(--blue-soft)' }}>
                <div style={{ fontSize: 9, color: 'var(--blue)', fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>ACTION ITEMS</div>
                <ul style={{ paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {openMinutes.actionItems!.map((a, i) => (
                    <li key={i} style={{ fontSize: 11, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                      <ListChecks size={11} style={{ stroke: 'var(--blue)', marginTop: 2, flex: 'none' }} /> {a}
                    </li>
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
            {!isMine(openMinutes) && (
              <div style={{ fontSize: 9.5, color: 'var(--faint)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle2 size={11} /> Read-only — only your own submissions can be edited or deleted by you.
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* ── add / edit editor ── */}
      {editor && (
        <MinutesEditor
          mode={editor.mode}
          minutes={editor.minutes}
          meetings={myMeetings}
          onClose={() => setEditor(null)}
        />
      )}

      {/* ── delete confirmation ── */}
      {confirmDelete && (
        <Modal
          title="Delete your minutes?"
          icon={
            <span className="tile sm orange">
              <Trash2 size={13} />
            </span>
          }
          onClose={() => setConfirmDelete(null)}
          foot={
            <div style={{ display: 'flex', gap: 9, justifyContent: 'flex-end', width: '100%' }}>
              <button className="btn ghost sm" onClick={() => setConfirmDelete(null)}>
                Keep
              </button>
              <button className="btn danger sm" onClick={() => del(confirmDelete)}>
                <Trash2 size={12} /> Delete Minutes
              </button>
            </div>
          }
        >
          <div style={{ fontSize: 11.5, color: 'var(--ink)', lineHeight: 1.6 }}>
            Your submission
            {confirmDelete.summary ? ` — “${confirmDelete.summary.slice(0, 90)}${confirmDelete.summary.length > 90 ? '…' : ''}”` : ''}
            {' '}will be permanently deleted together with its attachments. Colleagues&apos; and administrators&apos; minutes are never affected.
          </div>
        </Modal>
      )}
    </>
  );
}
