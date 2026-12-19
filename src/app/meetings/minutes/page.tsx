'use client';
/* =========================================================================
 * /meetings/minutes — View Meeting Minutes: minutes list, detail view
 * with tabs, right panel; create & edit minutes; download.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FileText, CalendarDays, Clock, MapPin, Users, Paperclip, Download, Pencil, Plus, ChevronRight, Trash2, CheckCircle2, ListChecks, Info, Search } from 'lucide-react';
import { useApp } from '@/components/meetings/DataProvider';
import type { Minutes } from '@/lib/meetings/types';
import PageBanner from '@/components/meetings/PageBanner';
import { Avatar, MeetingBadge, Modal, Empty } from '@/components/meetings/ui';
import AttachmentPicker from '@/components/meetings/AttachmentPicker';
import { fmtDate, fmtRange, durationLabel, downloadFile, downloadBlob, todayYMD, addDaysISO } from '@/lib/meetings/utils';

type Tab = 'minutes' | 'attendees' | 'actions' | 'attachments';
/* Meeting-date window filter (reference design): All Time / Last Week /
 * Last Month / Last 3 Months. */
type RangeKey = 'all' | 'week' | 'month' | 'quarter';
const RANGE_DAYS: Record<RangeKey, number | null> = { all: null, week: 7, month: 30, quarter: 90 };

export default function MeetingMinutesPage() {
  return (
    <React.Suspense fallback={<div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>}>
      <MeetingMinutes />
    </React.Suspense>
  );
}

function MeetingMinutes() {
  const { db, actions, toast } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const [focus, setFocus] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('minutes');
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<'all' | 'my' | 'team'>('all');
  const [range, setRange] = useState<RangeKey>('quarter');
  const [editor, setEditor] = useState<{ mode: 'create' | 'edit'; minutes?: Minutes } | null>(null);

  React.useEffect(() => {
    const f = params.get('focus');
    if (f) setFocus(f);
  }, [params]);

  /* Every minutes row paired with its meeting — the base for the tab
   * badges (per-scope counts) and the visible list. */
  const basePairs = useMemo(() => {
    if (!db) return [];
    return db.minutesList
      .map((min) => ({ min, meet: db.meetings.find((m) => m.id === min.meetingId)! }))
      .filter((x) => x.meet);
  }, [db]);

  const scopeCounts = useMemo(() => {
    if (!db) return { all: 0, my: 0, team: 0 };
    const myDept = db.employees.find((e) => e.id === db.currentUserId)?.department;
    return {
      all: basePairs.length,
      my: basePairs.filter((x) => x.meet.organizerId === db.currentUserId || x.meet.participantIds.includes(db.currentUserId)).length,
      team: basePairs.filter((x) => myDept && x.meet.department === myDept).length,
    };
  }, [db, basePairs]);

  const entries = useMemo(() => {
    if (!db) return [];
    const rangeDays = RANGE_DAYS[range];
    const cutoff = rangeDays === null ? null : addDaysISO(todayYMD(), -rangeDays);
    return basePairs
      .filter((x) => (scope === 'my' ? x.meet.organizerId === db.currentUserId || x.meet.participantIds.includes(db.currentUserId) : true))
      .filter((x) => (scope === 'team' ? x.meet.department === db.employees.find((e) => e.id === db.currentUserId)?.department : true))
      .filter((x) => (q.trim() ? x.meet.title.toLowerCase().includes(q.trim().toLowerCase()) : true))
      .filter((x) => (cutoff ? x.meet.date >= cutoff : true))
      .sort((a, b) => (b.meet.date + b.meet.startTime).localeCompare(a.meet.date + a.meet.startTime));
  }, [db, q, scope, range, basePairs]);

  const selected = entries.find((x) => x.min.id === (focus ?? entries[0]?.min.id)) ?? entries[0];
  const meeting = selected?.meet;

  const downloadableMeetings = db
    ? db.meetings.filter((m) => m.status === 'completed' && !db.minutesList.some((min) => min.meetingId === m.id))
    : [];

  if (!db) return <div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>;

  const downloadMinutes = (min: Minutes, title: string) => {
    const body = [
      `3Boxes HRMS — Meeting Minutes`,
      `================================`,
      `Meeting:    ${title}`,
      `Date:       ${fmtDate(meeting?.date ?? '')}`,
      `Time:       ${meeting ? fmtRange(meeting.startTime, meeting.endTime) : ''}`,
      `Location:   ${db.rooms.find((r) => r.id === meeting?.roomId)?.name ?? 'Online'}`,
      '',
      'SUMMARY',
      min.summary,
      '',
      'KEY DISCUSSION POINTS',
      ...min.keyPoints.map((k) => ` • ${k}`),
      '',
      'DECISIONS TAKEN',
      ...min.decisions.map((d) => ` ✓ ${d}`),
      '',
      'ATTACHMENTS',
      ...(min.attachments.length ? min.attachments.map((a) => ` • ${a.name} (${a.size})`) : [' (none)']),
      '',
      `Generated by the 3Boxes HRMS Meetings module on ${new Date().toLocaleString()}`,
    ].join('\n');
    downloadFile(`Minutes_${title.replace(/[^a-z0-9]+/gi, '_')}.txt`, body);
    toast('Minutes downloaded', 'success');
  };

  const tileCls = (i: number) => ['blue', 'green', 'purple', 'orange'][i % 4];

  return (
    <div className="content">
      <PageBanner
        icon={<FileText size={22} />}
        title="Meeting Minutes"
        subtitle="View and access meeting discussions and decisions."
        buttonLabel="Create Minutes"
        onButtonClick={() => setEditor({ mode: 'create' })}
      />

      {/* filter bar */}
      <div className="card" style={{ padding: 12 }}>
        <div className="pills">
          <button className={`pill${scope === 'all' ? ' on' : ''}`} onClick={() => setScope('all')}>
            All Meetings <span className="cnt">{scopeCounts.all}</span>
          </button>
          <button className={`pill${scope === 'my' ? ' on' : ''}`} onClick={() => setScope('my')}>
            My Meetings <span className="cnt">{scopeCounts.my}</span>
          </button>
          <button className={`pill${scope === 'team' ? ' on' : ''}`} onClick={() => setScope('team')}>
            Team Meetings <span className="cnt">{scopeCounts.team}</span>
          </button>
          <span className="spacer" style={{ marginLeft: 'auto' }} />
          <div className="inp inp-fixed" style={{ height: 32, width: 150, flex: 'none' }}>
            <CalendarDays size={13} />
            <select value={range} onChange={(e) => setRange(e.target.value as RangeKey)}>
              <option value="all">All Time</option>
              <option value="week">Last Week</option>
              <option value="month">Last Month</option>
              <option value="quarter">Last 3 Months</option>
            </select>
          </div>
          <div className="inp inp-fixed" style={{ height: 32, width: 210, flex: 'none' }}>
            <Search size={13} />
            <input placeholder="Search meeting…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="screen-3col">
        {/* -------- left: minutes list -------- */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {entries.map(({ min, meet }, i) => (
            <div key={min.id} className={`list-row${selected?.min.id === min.id ? ' on' : ''}`} onClick={() => { setFocus(min.id); setTab('minutes'); }}>
              <span className={`tile ${tileCls(i)}`} style={{ width: 34, height: 34, borderRadius: 9 }}>
                <FileText size={16} />
              </span>
              <div className="lr-main">
                <div className="lr-title">{meet.title}</div>
                <div className="lr-sub">
                  {fmtDate(meet.date)} · {fmtRange(meet.startTime, meet.endTime)}
                </div>
              </div>
              {meet.status === 'completed' && (
                <span className="bdg green" style={{ flex: 'none' }}>Completed</span>
              )}
              <ChevronRight size={13} style={{ stroke: 'var(--faint)' }} />
            </div>
          ))}
          {entries.length === 0 && <div className="card"><Empty text="No minutes match the filter." /></div>}
          <button className="btn ghost" onClick={() => setEditor({ mode: 'create' })}>
            <Plus size={13} /> Create Minutes
          </button>
        </div>

        {/* -------- center: detail -------- */}
        {selected && meeting ? (
          <div className="card" style={{ padding: 0 }}>
            <div style={{ padding: '14px 16px', borderBottom: '1px solid #f0f3f8' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="tile blue" style={{ width: 44, height: 44, borderRadius: 11 }}>
                  <Users size={20} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>{meeting.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2, display: 'flex', gap: 13, flexWrap: 'wrap' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <CalendarDays size={11} /> {fmtDate(meeting.date)}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={11} /> {fmtRange(meeting.startTime, meeting.endTime)}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <MapPin size={11} /> {db.rooms.find((r) => r.id === meeting.roomId)?.name ?? 'Online'}
                    </span>
                  </div>
                </div>
                <span className="bdg green">
                  <CheckCircle2 size={9} /> Meeting Completed
                </span>
              </div>
              <div style={{ display: 'flex', gap: 16, marginTop: 12, borderBottom: '1px solid #f0f3f8' }}>
                {(
                  [
                    ['minutes', 'Minutes'],
                    ['attendees', `Attendees (${meeting.participantIds.length})`],
                    ['actions', `Action Items (${db.actionItems.filter((a) => a.meetingId === meeting.id).length})`],
                    ['attachments', `Attachments (${selected.min.attachments.length})`],
                  ] as [Tab, string][]
                ).map(([t, label]) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    style={{
                      border: 'none', background: 'none', cursor: 'pointer', paddingBottom: 9,
                      fontSize: 11.5, fontWeight: 700, color: tab === t ? 'var(--blue)' : 'var(--muted)',
                      borderBottom: `2px solid ${tab === t ? 'var(--blue)' : 'transparent'}`,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {tab === 'minutes' && (
              <div style={{ padding: '6px 16px 16px' }}>
                <div className="blk">
                  <div className="b-head">
                    <span className="tile sm blue">
                      <FileText size={13} />
                    </span>
                    Meeting Summary
                  </div>
                  <div className="b-body" style={{ flex: 2.4 }}>{selected.min.summary}</div>
                </div>
                <div className="blk">
                  <div className="b-head">
                    <span className="tile sm blue">
                      <ListChecks size={13} />
                    </span>
                    Key Discussion Points
                  </div>
                  <div className="b-body" style={{ flex: 2.4 }}>
                    <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {selected.min.keyPoints.map((k) => (
                        <li key={k} style={{ display: 'flex', gap: 8 }}>
                          <i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--blue)', marginTop: 5, flex: 'none' }} />
                          {k}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="blk">
                  <div className="b-head">
                    <span className="tile sm green">
                      <CheckCircle2 size={13} />
                    </span>
                    Decisions Taken
                  </div>
                  <div className="b-body" style={{ flex: 2.4 }}>
                    <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {selected.min.decisions.map((d) => (
                        <li key={d} style={{ display: 'flex', gap: 8, color: 'var(--ink)', fontWeight: 600 }}>
                          <CheckCircle2 size={12} style={{ stroke: 'var(--green-deep)', marginTop: 3, flex: 'none' }} />
                          {d}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="blk">
                  <div className="b-head">
                    <span className="tile sm orange">
                      <ListChecks size={13} />
                    </span>
                    Action Items
                  </div>
                  <div className="b-body" style={{ flex: 2.4, minWidth: 0 }}>
                    <div className="tbl-wrap">
                    <table className="tbl">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Task</th>
                          <th>Owner</th>
                          <th>Due Date</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {db.actionItems
                          .filter((a) => a.meetingId === meeting.id)
                          .map((a, i) => (
                            <tr key={a.id}>
                              <td>{i + 1}</td>
                              <td className="t-title">{a.title}</td>
                              <td>{db.employees.find((e) => e.id === a.assignedToId)?.name}</td>
                              <td>{fmtDate(a.dueDate)}</td>
                              <td>
                                <span className={`bdg ${a.status === 'pending' ? 'amber' : a.status === 'in-progress' ? 'blue' : 'green'}`}>
                                  {a.status === 'pending' ? 'Pending' : a.status === 'in-progress' ? 'In Progress' : 'Completed'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        {db.actionItems.filter((a) => a.meetingId === meeting.id).length === 0 && (
                          <tr>
                            <td colSpan={5} style={{ color: 'var(--muted)' }}>
                              No action items recorded for this meeting.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 9, paddingTop: 4 }}>
                  <button className="btn soft sm" onClick={() => downloadMinutes(selected.min, meeting.title)}>
                    <Download size={12} /> Download Minutes
                  </button>
                  <button className="btn ghost sm" onClick={() => setEditor({ mode: 'edit', minutes: selected.min })}>
                    <Pencil size={12} /> Edit Minutes
                  </button>
                  <button
                    className="btn danger sm"
                    onClick={() => {
                      actions.deleteMinutes(selected.min.id);
                      setFocus(null);
                    }}
                  >
                    <Trash2 size={12} /> Delete
                  </button>
                </div>
              </div>
            )}

            {tab === 'attendees' && (
              <div style={{ padding: 16 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: 10 }}>
                  {[db.employees.find((e) => e.id === meeting.organizerId), ...meeting.participantIds.map((id) => db.employees.find((e) => e.id === id))]
                    .filter(Boolean)
                    .map((e) => {
                      const rec = meeting.attendance.find((a) => a.employeeId === e!.id);
                      const st = rec?.status ?? (meeting.organizerId === e!.id ? 'attended' : 'pending');
                      return (
                        <div key={e!.id} style={{ display: 'flex', alignItems: 'center', gap: 10, border: '1px solid var(--border)', borderRadius: 11, padding: 10 }}>
                          <Avatar e={e!} size={30} ring={false} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 11.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e!.name}</div>
                            <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>{meeting.organizerId === e!.id ? 'Organizer' : e!.role}</div>
                          </div>
                          <span style={{ marginLeft: 'auto' }} className={`bdg ${st === 'attended' ? 'green' : st === 'missed' ? 'red' : 'amber'}`}>
                            {st === 'attended' ? 'Attended' : st === 'missed' ? 'Missed' : 'Pending'}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {tab === 'actions' && (
              <div style={{ padding: 16 }}>
                <button className="btn soft sm" onClick={() => router.push(`/meetings/actions?meeting=${meeting.id}`)}>
                  <ListChecks size={12} /> Manage in Action Items
                </button>
                <div className="tbl-wrap">
                <table className="tbl" style={{ marginTop: 12 }}>
                  <thead>
                    <tr>
                      <th>Task</th>
                      <th>Assigned To</th>
                      <th>Priority</th>
                      <th>Due Date</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.actionItems
                      .filter((a) => a.meetingId === meeting.id)
                      .map((a) => (
                        <tr key={a.id}>
                          <td className="t-title">{a.title}</td>
                          <td>{db.employees.find((e) => e.id === a.assignedToId)?.name}</td>
                          <td>
                            <span className={`bdg ${a.priority === 'high' ? 'red' : a.priority === 'medium' ? 'amber' : 'green'}`}>{a.priority}</span>
                          </td>
                          <td>{fmtDate(a.dueDate)}</td>
                          <td>
                            <span className={`bdg ${a.status === 'pending' ? 'amber' : a.status === 'in-progress' ? 'blue' : 'green'}`}>
                              {a.status === 'pending' ? 'Pending' : a.status === 'in-progress' ? 'In Progress' : 'Completed'}
                            </span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}

            {tab === 'attachments' && (
              <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 9 }}>
                {selected.min.attachments.map((a) => (
                  <div key={(a.id ?? a.name)} className={`att ${a.kind}`}>
                    <span className="ic">
                      <Paperclip size={15} />
                    </span>
                    <span className="nm">
                      {a.name}
                      <small>
                        {a.size}
                        {a.mime ? ` · ${a.mime}` : ''}
                        {a.stored ? ' · stored' : ' · seeded sample (no file bytes)'}
                      </small>
                    </span>
                    <button
                      className="dl"
                      title={a.stored ? 'Download attachment' : 'Prototype seed attachment — no file was uploaded for it'}
                      onClick={async () => {
                        try {
                          const blob = await actions.getAttachmentBlob(a);
                          downloadBlob(a.name, blob);
                          toast(`“${a.name}” downloaded.`, 'success');
                        } catch (err) {
                          toast(err instanceof Error ? err.message : 'Download failed.', 'error');
                        }
                      }}
                    >
                      <Download size={14} />
                    </button>
                  </div>
                ))}
                {selected.min.attachments.length === 0 && <Empty text="No attachments for these minutes." />}
              </div>
            )}
          </div>
        ) : (
          <div className="card">
            <Empty text="Select a minutes entry from the list, or create minutes for a completed meeting." />
          </div>
        )}

        {/* -------- right panel -------- */}
        {selected && meeting && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="card">
              <div className="card-head">
                <span className="tile sm blue">
                  <CalendarDays size={13} />
                </span>
                <h3>Meeting Details</h3>
              </div>
              <div style={{ padding: '10px 13px' }}>
                <div className="drow">
                  <span className="k"><CalendarDays size={13} /> Date</span>
                  <span className="v">{fmtDate(meeting.date)}</span>
                </div>
                <div className="drow">
                  <span className="k"><Clock size={13} /> Time</span>
                  <span className="v">{fmtRange(meeting.startTime, meeting.endTime)}</span>
                </div>
                <div className="drow">
                  <span className="k"><Clock size={13} /> Duration</span>
                  <span className="v">{durationLabel(meeting.startTime, meeting.endTime)}</span>
                </div>
                <div className="drow">
                  <span className="k"><MapPin size={13} /> Location</span>
                  <span className="v">{db.rooms.find((r) => r.id === meeting.roomId)?.name ?? 'Online'}</span>
                </div>
                <div className="drow">
                  <span className="k"><Users size={13} /> Type</span>
                  <span className="v">{meeting.type === 'online' ? 'Online' : meeting.type === 'in-person' ? 'In Person' : 'Hybrid'}</span>
                </div>
                <div className="drow">
                  <span className="k"><Info size={13} /> Status</span>
                  <span className="v"><MeetingBadge s={meeting.status} /></span>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <span className="tile sm purple">
                  <Users size={13} />
                </span>
                <h3>Meeting Participants</h3>
              </div>
              <div style={{ padding: '13px 13px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {[meeting.organizerId, ...meeting.participantIds].map((id) => {
                    const e = db.employees.find((x) => x.id === id);
                    if (!e) return null;
                    return <Avatar key={id} e={e} size={30} />;
                  })}
                </div>
                <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 8 }}>
                  {meeting.participantIds.length + 1} participants · attendance shown in the Attendees tab
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <span className="tile sm orange">
                  <Paperclip size={13} />
                </span>
                <h3>Attachments</h3>
              </div>
              <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {selected.min.attachments.map((a) => (
                  <div key={(a.id ?? a.name)} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
                    <span className={`att ${a.kind}`} style={{ padding: '5px 8px' }}>
                      <span className="ic">
                        <Paperclip size={13} />
                      </span>
                      <span className="nm">
                        {a.name} <small>{a.size}{a.stored ? ' · stored' : ' · placeholder'}</small>
                      </span>
                    </span>
                  </div>
                ))}
                {selected.min.attachments.length === 0 && <span className="hint">No attachments.</span>}
              </div>
            </div>

            <button className="btn soft" onClick={() => downloadMinutes(selected.min, meeting.title)}>
              <Download size={13} /> Download Minutes
            </button>
          </div>
        )}
      </div>

      {editor && <MinutesEditor initial={editor.minutes} meetings={editor.mode === 'create' ? downloadableMeetings : []} onClose={() => setEditor(null)} />}
    </div>
  );
}

/* --------------------------- create / edit modal -------------------------- */
function MinutesEditor({
  initial,
  meetings,
  onClose,
}: {
  initial?: Minutes;
  meetings: { id: string; title: string; date: string }[];
  onClose: () => void;
}) {
  const { actions } = useApp();
  const { db } = useApp();
  const target = initial?.meetingId ?? meetings[0]?.id ?? '';
  const [meetingId, setMeetingId] = useState(target);
  const [summary, setSummary] = useState(initial?.summary ?? '');
  const [kp, setKp] = useState((initial?.keyPoints ?? []).join('\n'));
  const [dec, setDec] = useState((initial?.decisions ?? []).join('\n'));
  const [atts, setAtts] = useState(initial?.attachments ?? []);
  const [err, setErr] = useState('');

  const save = async () => {
    if (!meetingId) {
      setErr('Select the meeting these minutes belong to.');
      return;
    }
    if (!summary.trim()) {
      setErr('Summary is required.');
      return;
    }
    const input = {
      meetingId,
      summary: summary.trim(),
      keyPoints: kp.split('\n').map((s) => s.trim()).filter(Boolean),
      decisions: dec.split('\n').map((s) => s.trim()).filter(Boolean),
      attachments: atts,
    };
    if (initial) {
      const ok = await actions.updateMinutes(initial.id, input);
      if (ok) onClose();
    } else {
      const ok = await actions.createMinutes(input);
      if (ok) onClose();
    }
  };

  return (
    <Modal
      wide
      icon={<span className="tile sm blue"><FileText size={13} /></span>}
      title={initial ? 'Edit Minutes' : 'Create Minutes'}
      onClose={onClose}
      foot={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <div style={{ marginLeft: 'auto' }}>
            <button className="btn primary" onClick={save}>
              <CheckCircle2 size={13} /> {initial ? 'Save Minutes' : 'Create Minutes'}
            </button>
          </div>
        </>
      }
    >
      {err && <div className="error-text">{err}</div>}
      <div className="field">
        <label>
          Meeting <span className="req">*</span>
        </label>
        <div className="inp">
          <CalendarDays size={14} />
          <select value={meetingId} onChange={(e) => setMeetingId(e.target.value)} disabled={!!initial}>
            {(initial ? db!.meetings.filter((m) => m.id === initial.meetingId) : meetings).map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} — {fmtDate(m.date)}
              </option>
            ))}
          </select>
        </div>
        {!initial && <span className="hint">Only completed meetings without minutes are listed. {meetings.length === 0 && 'All completed meetings already have minutes — complete a meeting first.'}</span>}
      </div>
      <div className="field">
        <label>
          Meeting Summary <span className="req">*</span>
        </label>
        <div className="inp textarea">
          <textarea rows={3} placeholder="What was this meeting about?" value={summary} onChange={(e) => setSummary(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label>Key Discussion Points (one per line)</label>
        <div className="inp textarea">
          <textarea rows={4} placeholder={'e.g. Quarterly performance exceeded targets\nBudget variance discussed'} value={kp} onChange={(e) => setKp(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label>Decisions Taken (one per line)</label>
        <div className="inp textarea">
          <textarea rows={3} placeholder={'e.g. Proceed with the Q1 launch as planned'} value={dec} onChange={(e) => setDec(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label>Attachments</label>
        <AttachmentPicker
          value={atts}
          onChange={setAtts}
          context={initial ? { minutesId: initial.id, meetingId: initial.meetingId } : { meetingId: meetingId || undefined }}
          compact
        />
      </div>
    </Modal>
  );
}
