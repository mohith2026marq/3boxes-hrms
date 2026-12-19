'use client';
/* =========================================================================
 * /meetings/actions — Track Action Items: stat cards, filter pills +
 * employee/department/priority filters, table with inline status changes,
 * progress ring, upcoming deadlines, quick actions.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ListChecks, CalendarDays, Hourglass, Clock, Flag, MoreVertical, Plus, BarChart3, Download, CalendarCheck, Lightbulb, ChevronRight, Pencil, Trash2, CheckCircle2 } from 'lucide-react';
import { useApp } from '@/components/meetings/DataProvider';
import type { ActionItem, ActionItemInput, ActionStatus, Priority } from '@/lib/meetings/types';
import { meetingPhase, PHASE_BADGES } from '@/lib/meetings/status';
import PageBanner from '@/components/meetings/PageBanner';
import { Avatar, StatusBadge, PriorityBadge, OverdueBadge, DueSoonBadge, Modal, Menu, Empty } from '@/components/meetings/ui';
import { fmtDate, fmtDateShort, todayYMD, addDaysISO, downloadFile, isOverdue } from '@/lib/meetings/utils';

type Pill = 'all' | 'pending' | 'in-progress' | 'completed' | 'overdue';
/* Due-date window filter (reference design): All Time / Last Week /
 * Last Month / Last 3 Months. */
type RangeKey = 'all' | 'week' | 'month' | 'quarter';
const RANGE_DAYS: Record<RangeKey, number | null> = { all: null, week: 7, month: 30, quarter: 90 };

export default function TrackActionItemsPage() {
  return (
    <React.Suspense fallback={<div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>}>
      <TrackActionItems />
    </React.Suspense>
  );
}

function TrackActionItems() {
  const { db, actions, toast, now } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const [pill, setPill] = useState<Pill>((params.get('filter') as Pill) ?? 'all');
  const [q, setQ] = useState('');
  const [emp, setEmp] = useState('all');
  const [dept, setDept] = useState('all');
  const [prio, setPrio] = useState('all');
  const [range, setRange] = useState<RangeKey>('all');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ item?: ActionItem } | null>(null);
  const [analytics, setAnalytics] = useState(false);

  const meetingFilter = params.get('meeting');

  const list = useMemo(() => {
    if (!db) return [];
    let arr = [...db.actionItems];
    if (pill === 'overdue') arr = arr.filter((a) => isOverdue(a.dueDate, a.status));
    else if (pill !== 'all') arr = arr.filter((a) => a.status === pill);
    if (meetingFilter) arr = arr.filter((a) => a.meetingId === meetingFilter);
    if (q.trim()) arr = arr.filter((a) => a.title.toLowerCase().includes(q.trim().toLowerCase()));
    if (emp !== 'all') arr = arr.filter((a) => a.assignedToId === emp);
    if (dept !== 'all') arr = arr.filter((a) => a.department === dept);
    if (prio !== 'all') arr = arr.filter((a) => a.priority === prio);
    const rangeDays = RANGE_DAYS[range];
    if (rangeDays !== null) {
      const cutoff = addDaysISO(todayYMD(), -rangeDays);
      arr = arr.filter((a) => a.dueDate >= cutoff);
    }
    return arr.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [db, pill, q, emp, dept, prio, range, meetingFilter]);

  const stats = useMemo(() => {
    if (!db) return { total: 0, pending: 0, inprog: 0, done: 0, overdue: 0 };
    return {
      total: db.actionItems.length,
      pending: db.actionItems.filter((a) => a.status === 'pending').length,
      inprog: db.actionItems.filter((a) => a.status === 'in-progress').length,
      done: db.actionItems.filter((a) => a.status === 'completed').length,
      overdue: db.actionItems.filter((a) => isOverdue(a.dueDate, a.status)).length,
    };
  }, [db]);

  const upcoming = useMemo(() => {
    if (!db) return [];
    return db.actionItems
      .filter((a) => a.status !== 'completed' && a.dueDate >= addDaysISO(todayYMD(), -3))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 3);
  }, [db]);

  // Meeting-linked view: every meeting + the action items linked to it. The
  // status shown is the MEETING's phase (upcoming/ongoing/completed/missed/
  // cancelled) — deliberately separate from action-item status.
  const meetingProgress = useMemo(() => {
    if (!db) return [];
    return [...db.meetings]
      .sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))
      .map((meeting) => {
        const items = db.actionItems.filter((a) => a.meetingId === meeting.id);
        const done = items.filter((a) => a.status === 'completed').length;
        return { meeting, items, done, pct: items.length ? Math.round((done / items.length) * 100) : 0 };
      });
  }, [db]);

  if (!db) return <div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>;

  const donePct = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
  const C = 2 * Math.PI * 44;

  const downloadReport = () => {
    const rows = db.actionItems.map((a) => ({
      Title: a.title,
      'Related Meeting': db.meetings.find((m) => m.id === a.meetingId)?.title ?? '—',
      'Assigned To': db.employees.find((e) => e.id === a.assignedToId)?.name ?? '—',
      Department: a.department,
      'Due Date': a.dueDate,
      Priority: a.priority,
      Status: a.status,
      Overdue: isOverdue(a.dueDate, a.status) ? 'yes' : 'no',
    }));
    const head = Object.keys(rows[0] ?? { Title: '' }).join(',');
    const body = rows.map((r) => Object.values(r).map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadFile('action_items_report.csv', `${head}\n${body}`, 'text/csv');
    toast('Action items report downloaded', 'success');
  };

  const statCards: { label: string; num: number; tile: string; icon: React.ReactNode; pill: Pill }[] = [
    { label: 'Total Action Items', num: stats.total, tile: 'purple', icon: <CalendarDays size={20} />, pill: 'all' },
    { label: 'Pending', num: stats.pending, tile: 'blue', icon: <Hourglass size={20} />, pill: 'pending' },
    { label: 'In Progress', num: stats.inprog, tile: 'green', icon: <CheckCircle2 size={20} />, pill: 'in-progress' },
    { label: 'Completed', num: stats.done, tile: 'orange', icon: <Flag size={20} />, pill: 'completed' },
  ];

  return (
    <div className="content">
      <PageBanner
        icon={<ListChecks size={22} />}
        title="Track Action Items"
        subtitle="Monitor and stay on top of your meeting action items."
        buttonLabel="Add New Action Item"
        onButtonClick={() => setEditor({})}
      />

      <section className="kpis">
        {statCards.map((c) => (
          <button type="button" className="kpi kpi-btn" key={c.label} onClick={() => setPill(c.pill)} title={`Filter by status: ${c.label}`}>
            <div className="kpi-row">
              <span className={`tile ${c.tile}`}>{c.icon}</span>
              <div className="kpi-main">
                <div className="kpi-top">
                  <span className="kpi-num">{c.num}</span>
                </div>
                <div className="kpi-label">{c.label}</div>
              </div>
            </div>
            <div className="kpi-foot">
              <ChevronRight size={12} />
            </div>
          </button>
        ))}
      </section>

      <div className="screen-2col">
        {/* -------- main table -------- */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card" style={{ padding: 12 }}>
            <div className="pills">
              {(
                [
                  ['all', 'All', stats.total],
                  ['pending', 'Pending', stats.pending],
                  ['in-progress', 'In Progress', stats.inprog],
                  ['completed', 'Completed', stats.done],
                  ['overdue', 'Overdue', stats.overdue],
                ] as [Pill, string, number][]
              ).map(([p, label, n]) => (
                <button key={p} className={`pill${pill === p ? ' on' : ''}`} onClick={() => setPill(p)}>
                  {label} <span className="cnt">{n}</span>
                </button>
              ))}
            </div>
            <div className="fbar" style={{ marginTop: 10 }}>
              <div className="inp inp-fixed" style={{ minWidth: 120 }}>
                <CalendarDays size={13} />
                <select value={range} onChange={(e) => setRange(e.target.value as RangeKey)}>
                  <option value="all">All Time</option>
                  <option value="week">Last Week</option>
                  <option value="month">Last Month</option>
                  <option value="quarter">Last 3 Months</option>
                </select>
              </div>
              <div className="inp" style={{ flex: '1 1 180px' }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width={14} height={14}>
                  <circle cx="11" cy="11" r="7" />
                  <path d="m21 21-4.5-4.5" />
                </svg>
                <input placeholder="Search action items…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <div className="inp inp-fixed" style={{ minWidth: 130 }}>
                <select value={emp} onChange={(e) => setEmp(e.target.value)}>
                  <option value="all">All Employees</option>
                  {db.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="inp inp-fixed" style={{ minWidth: 125 }}>
                <select value={dept} onChange={(e) => setDept(e.target.value)}>
                  <option value="all">All Departments</option>
                  {Array.from(new Set(db.actionItems.map((a) => a.department))).map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div className="inp inp-fixed" style={{ minWidth: 115 }}>
                <select value={prio} onChange={(e) => setPrio(e.target.value)}>
                  <option value="all">All Priorities</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <span className="tile sm purple">
                <ListChecks size={13} />
              </span>
              <h3>Action Items ({list.length})</h3>
              <span className="spacer" />
              <button className="link" onClick={() => setEditor({})}>
                <Plus size={10} /> New Action Item
              </button>
            </div>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Task / Action Item</th>
                    <th>Related Meeting</th>
                    <th>Assigned To</th>
                    <th>Due Date</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((a, i) => {
                    const assignee = db.employees.find((e) => e.id === a.assignedToId);
                    const meeting = db.meetings.find((m) => m.id === a.meetingId);
                    const overdue = isOverdue(a.dueDate, a.status);
                    const soon = !overdue && a.status !== 'completed' && a.dueDate <= addDaysISO(todayYMD(), 7);
                    return (
                      <tr key={a.id} style={overdue ? { background: '#fff8f6' } : undefined}>
                        <td>{i + 1}</td>
                        <td className="t-title cell-ellip" title={a.title}>{a.title}</td>
                        <td>
                          {meeting ? (
                            <button className="link cell-ellip" onClick={() => router.push(`/meetings/all?focus=${meeting.id}`)} title={meeting.title}>
                              {meeting.title}
                            </button>
                          ) : (
                            <span style={{ color: 'var(--faint)' }}>—</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                            <Avatar e={assignee!} size={22} ring={false} />
                            <span style={{ whiteSpace: 'nowrap' }}>{assignee?.name}</span>
                          </div>
                        </td>
                        <td>
                          <div>{fmtDate(a.dueDate)}</div>
                          {overdue && <OverdueBadge />}
                          {soon && <DueSoonBadge />}
                        </td>
                        <td>
                          <StatusBadge s={a.status} />
                        </td>
                        <td>
                          <PriorityBadge p={a.priority} />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div className="act-cell" style={{ position: 'relative' }}>
                            {a.status === 'pending' && (
                              <button
                                className="icon-act"
                                onClick={() => actions.setActionStatus(a.id, 'in-progress')}
                                title="Mark In Progress"
                              >
                                <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 5.5v13l11-6.5z"/></svg>
                              </button>
                            )}
                            {a.status === 'in-progress' && (
                              <button
                                className="icon-act done"
                                onClick={() => actions.setActionStatus(a.id, 'completed')}
                                title="Mark Completed"
                              >
                                <CheckCircle2 size={12} />
                              </button>
                            )}
                            <button className="kebab" onClick={() => setMenuFor(menuFor === a.id ? null : a.id)}>
                              <MoreVertical size={15} />
                            </button>
                            {menuFor === a.id && (
                              <Menu
                                items={[
                                  { label: 'Edit', onClick: () => setEditor({ item: a }), icon: <Pencil size={13} /> },
                                  { label: 'Mark Pending', onClick: () => actions.setActionStatus(a.id, 'pending') },
                                  { label: 'Mark In Progress', onClick: () => actions.setActionStatus(a.id, 'in-progress') },
                                  { label: 'Mark Completed', onClick: () => actions.setActionStatus(a.id, 'completed') },
                                  { label: 'Delete', danger: true, onClick: () => actions.deleteActionItem(a.id), icon: <Trash2 size={13} /> },
                                ]}
                                onClose={() => setMenuFor(null)}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {list.length === 0 && (
                    <tr>
                      <td colSpan={8}>
                        <Empty text="No action items match the current filters." />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* -------- right rail -------- */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card">
            <div className="card-head">
              <span className="tile sm blue">
                <BarChart3 size={13} />
              </span>
              <h3>Action Items Progress</h3>
            </div>
            <div style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 14 }}>
              <div className="ring">
                <svg width="110" height="110" viewBox="0 0 108 108">
                  <circle cx="54" cy="54" r="44" fill="none" stroke="#eef2f8" strokeWidth="11" />
                  <path
                    d={arc(54, 54, 44, (donePct / 100) * C)}
                    fill="none"
                    stroke="url(#gradRing)"
                    strokeWidth="11"
                    strokeLinecap="round"
                  />
                  <defs>
                    <linearGradient id="gradRing" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0" stopColor="#4f6bf5" />
                      <stop offset="1" stopColor="#8b5cf6" />
                    </linearGradient>
                  </defs>
                </svg>
                <div className="ring-center">
                  <b>{donePct}%</b>
                  <small>COMPLETED</small>
                </div>
              </div>
              <div className="legend">
                <div className="lg">
                  <i style={{ background: '#4f6bf5' }} /> In Progress <b>{stats.inprog}</b>
                </div>
                <div className="lg">
                  <i style={{ background: '#f59e0b' }} /> Pending <b>{stats.pending}</b>
                </div>
                <div className="lg">
                  <i style={{ background: '#22c55e' }} /> Completed <b>{stats.done}</b>
                </div>
              </div>
            </div>
          </div>

          <div className="card" style={{ background: '#eef1ff', border: '1px solid #dbe4ff' }}>
            <div className="card-head" style={{ borderBottom: '1px solid #dbe4ff' }}>
              <span className="tile sm blue">
                <CalendarDays size={13} />
              </span>
              <h3>Upcoming Deadlines</h3>
              <span className="spacer" />
              <button className="link" onClick={() => setPill('overdue')}>
                View All <ChevronRight size={10} />
              </button>
            </div>
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {upcoming.map((a) => {
                const overdue = isOverdue(a.dueDate, a.status);
                const soon = !overdue && a.dueDate <= addDaysISO(todayYMD(), 7);
                return (
                  <div key={a.id} style={{ background: '#fff', borderRadius: 10, padding: '9px 11px', border: '1px solid #dbe4ff' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <Clock size={12} style={{ stroke: '#f59e0b' }} />
                      <b style={{ fontSize: 11.5 }}>{fmtDate(a.dueDate)}</b>
                      <span style={{ marginLeft: 'auto' }}>
                        {overdue ? <OverdueBadge /> : soon ? <DueSoonBadge /> : <span className="bdg slate">Later</span>}
                      </span>
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 3 }}>{a.title}</div>
                  </div>
                );
              })}
              {upcoming.length === 0 && <span className="hint">Nothing due soon — great!</span>}
            </div>
          </div>

          {/* ── Meeting-linked view: every meeting and its action-item progress
             * (kept in sync with the same shared store the All Meetings page uses) ── */}
          <div className="card">
            <div className="card-head">
              <span className="tile sm blue">
                <CalendarCheck size={13} />
              </span>
              <h3>Meeting Progress</h3>
              <span className="spacer" />
              <button className="link" onClick={() => router.push('/meetings/all')}>
                All Meetings <ChevronRight size={10} />
              </button>
            </div>
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {meetingProgress.map(({ meeting, items, done, pct }) => (
                <button
                  key={meeting.id}
                  onClick={() => router.push(`/meetings/all?focus=${meeting.id}`)}
                  style={{ background: '#fff', borderRadius: 10, padding: '9px 11px', border: '1px solid var(--border)', textAlign: 'left', cursor: 'pointer', display: 'block', width: '100%' }}
                  title={`${meeting.title} — ${items.length} linked action item${items.length === 1 ? '' : 's'}`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <b style={{ fontSize: 11.5, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{meeting.title}</b>
                    <span className={`bdg ${PHASE_BADGES[meetingPhase(meeting, now)].cls}`}>{PHASE_BADGES[meetingPhase(meeting, now)].label}</span>
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted)', margin: '4px 0 5px' }}>
                    {fmtDateShort(meeting.date)} · {items.length} action item{items.length === 1 ? '' : 's'} · {done} completed
                  </div>
                  <div style={{ height: 4, borderRadius: 4, background: '#eef2f8', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg,#4f6bf5,#8b5cf6)' }} />
                  </div>
                </button>
              ))}
              {meetingProgress.length === 0 && <span className="hint">No meetings with action items yet.</span>}
            </div>
          </div>

          <div className="card" style={{ background: '#f3f3ff' }}>
            <div className="card-head" style={{ borderBottom: '1px solid #e4e4f8' }}>
              <span className="tile sm purple">
                <Lightbulb size={13} />
              </span>
              <h3>Quick Actions</h3>
            </div>
            <div style={{ padding: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
              <button className="btn primary sm" style={{ width: '100%' }} onClick={() => setEditor({})}>
                <Plus size={12} /> Add New Item
              </button>
              <button className="btn ghost sm" style={{ width: '100%', color: 'var(--blue)', borderColor: '#c9dcfb' }} onClick={() => router.push('/meetings/minutes')}>
                <CalendarCheck size={12} /> Related Meeting
              </button>
              <button className="btn ghost sm" style={{ width: '100%', color: 'var(--green-deep)', borderColor: '#b5ecd0' }} onClick={downloadReport}>
                <Download size={12} /> Download Report
              </button>
              <button className="btn ghost sm" style={{ width: '100%', background: '#eeebfb', color: '#7c3aed', borderColor: '#d9d2f8' }} onClick={() => setAnalytics(true)}>
                <BarChart3 size={12} /> View Analytics
              </button>
            </div>
          </div>
        </div>
      </div>

      {editor && (
        <ActionEditor
          item={editor.item}
          onClose={() => setEditor(null)}
          onSubmit={async (input) => {
            if (editor.item) {
              const ok = await actions.updateActionItem(editor.item.id, input);
              if (ok) setEditor(null);
            } else {
              const ok = await actions.createActionItem(input);
              if (ok) setEditor(null);
            }
          }}
        />
      )}

      {analytics && <AnalyticsModal onClose={() => setAnalytics(false)} />}
    </div>
  );
}

/* ---------------------------- editor modal ------------------------------- */
function ActionEditor({ item, onClose, onSubmit }: { item?: ActionItem; onClose: () => void; onSubmit: (i: ActionItemInput) => void }) {
  const { db } = useApp();
  const [title, setTitle] = useState(item?.title ?? '');
  const [meetingId, setMeetingId] = useState(item?.meetingId ?? '');
  const [assignee, setAssignee] = useState(item?.assignedToId ?? db?.currentUserId ?? '');
  const [due, setDue] = useState(item?.dueDate ?? addDaysISO(todayYMD(), 7));
  const [priority, setPriority] = useState<Priority>(item?.priority ?? 'medium');
  const [status, setStatus] = useState<ActionStatus>(item?.status ?? 'pending');
  const [desc, setDesc] = useState(item?.description ?? '');
  const [err, setErr] = useState('');
  if (!db) return null;

  const submit = () => {
    if (!title.trim()) {
      setErr('Title is required');
      return;
    }
    const emp = db.employees.find((e) => e.id === assignee);
    onSubmit({
      title: title.trim(),
      meetingId: meetingId || null,
      assignedToId: assignee,
      department: emp?.department ?? 'Administration',
      dueDate: due,
      priority,
      status,
      description: desc.trim(),
    });
  };

  return (
    <Modal
      icon={<span className="tile sm purple"><ListChecks size={13} /></span>}
      title={item ? 'Edit Action Item' : 'New Action Item'}
      onClose={onClose}
      foot={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <div style={{ marginLeft: 'auto' }}>
            <button className="btn primary" onClick={submit}>
              <CheckCircle2 size={13} /> {item ? 'Save Action Item' : 'Create Action Item'}
            </button>
          </div>
        </>
      }
    >
      {err && <div className="error-text">{err}</div>}
      <div className="field">
        <label>
          Task / Action Item <span className="req">*</span>
        </label>
        <div className="inp">
          <input placeholder="e.g. Prepare Q4 business review report" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label>Related Meeting</label>
        <div className="inp">
          <select value={meetingId} onChange={(e) => setMeetingId(e.target.value)}>
            <option value="">— None —</option>
            {db.meetings.filter((m) => m.status !== 'cancelled').map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} — {fmtDate(m.date)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
        <div className="field">
          <label>Assigned To</label>
          <div className="inp">
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              {db.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label>Due Date</label>
          <div className="inp">
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
        <div className="field">
          <label>Priority</label>
          <div className="inp">
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label>Status</label>
          <div className="inp">
            <select value={status} onChange={(e) => setStatus(e.target.value as ActionStatus)}>
              <option value="pending">Pending</option>
              <option value="in-progress">In Progress</option>
              <option value="completed">Completed</option>
            </select>
          </div>
        </div>
      </div>
      <div className="field">
        <label>Description (optional)</label>
        <div className="inp textarea">
          <textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

/* ---------------------------- analytics modal ----------------------------- */
function AnalyticsModal({ onClose }: { onClose: () => void }) {
  const { db } = useApp();
  if (!db) return null;
  const byEmp = db.employees.map((e) => ({
    name: e.name,
    total: db.actionItems.filter((a) => a.assignedToId === e.id).length,
    done: db.actionItems.filter((a) => a.assignedToId === e.id && a.status === 'completed').length,
    overdue: db.actionItems.filter((a) => a.assignedToId === e.id && isOverdue(a.dueDate, a.status)).length,
  })).filter((r) => r.total > 0);
  const max = Math.max(1, ...byEmp.map((r) => r.total));
  const byPrio = (['high', 'medium', 'low'] as Priority[]).map((p) => ({ p, n: db.actionItems.filter((a) => a.priority === p).length }));

  return (
    <Modal
      wide
      icon={<span className="tile sm purple"><BarChart3 size={13} /></span>}
      title="Action Items Analytics"
      onClose={onClose}
    >
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 8 }}>By employee</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {byEmp.map((r) => (
            <div key={r.name} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5 }}>
              <span style={{ width: 120, flex: 'none', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
              <span style={{ flex: 1, background: '#f4f6f9', borderRadius: 6, height: 12, overflow: 'hidden' }}>
                <span style={{ display: 'block', height: '100%', width: `${(r.total / max) * 100}%`, background: 'linear-gradient(90deg,#4f6bf5,#8b5cf6)' }} />
              </span>
              <span style={{ flex: 'none', color: 'var(--muted)' }}>
                {r.total} · {r.done} done{r.overdue ? ` · ${r.overdue} overdue` : ''}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 800, margin: '4px 0 8px' }}>By priority</div>
        <div style={{ display: 'flex', gap: 10 }}>
          {byPrio.map(({ p, n }) => (
            <div key={p} style={{ flex: 1, border: '1px solid var(--border)', borderRadius: 10, padding: 11, textAlign: 'center' }}>
              <PriorityBadge p={p} />
              <div style={{ fontSize: 17, fontWeight: 800, marginTop: 6 }}>{n}</div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function arc(cx: number, cy: number, r: number, len: number): string {
  const a = len / r;
  const x = cx + r * Math.cos(-Math.PI / 2 + a);
  const y = cy + r * Math.sin(-Math.PI / 2 + a);
  return `M${cx} ${cy - r} A${r} ${r} 0 ${a > Math.PI ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}`;
}
