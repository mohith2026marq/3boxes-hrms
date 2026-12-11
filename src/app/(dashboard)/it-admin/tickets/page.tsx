'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  FiPlus, FiX, FiSearch, FiUser,
  FiClock, FiAlertTriangle, FiCheckCircle, FiCircle,
} from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/authStore';
import { getAuthHeaders } from '@/lib/token-storage';

/* ================================================================
   IT Support Tickets – 3Boxes HRMS IT Admin
   W2B-ACCOUNTS / Fix 4 — now backed by the REAL ticket engine
   (/api/tickets). Contracts (src/app/api/tickets/route.ts + [id]/route.ts):
     GET    /api/tickets            → { tickets, pagination }
            ticket: { id, ticketId, subject, description, priority, status,
                      requesterName, requesterId, assignedAgentName,
                      category (name string), slaDeadline, createdAt }
     POST   /api/tickets             → { ticket } (subject + description required)
     PATCH  /api/tickets/[id]        → { status, assignedAgentId, ... }
     DELETE /api/tickets/[id]        → { success }
   The hardcoded demo ticket fallback was removed. Requester / category /
   assignee fields the API derives server-side (requester = the logged-in
   user; category from the ticket category registry) were dropped from the
   create form instead of being faked. */

type TicketPriority = 'low' | 'medium' | 'high' | 'critical';
type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

interface Ticket {
  id: string;
  ticketId: string;
  subject: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  requesterName: string;
  assignedAgentName: string | null;
  category: string;
  createdAt: string;
}

const PRIORITY_CFG: Record<TicketPriority, { bg: string; text: string; border: string }> = {
  low:      { bg: 'bg-emerald-100', text: 'text-emerald-700', border: 'border-l-emerald-400' },
  medium:   { bg: 'bg-amber-100', text: 'text-amber-700', border: 'border-l-amber-400' },
  high:     { bg: 'bg-orange-100', text: 'text-orange-700', border: 'border-l-orange-400' },
  critical: { bg: 'bg-red-100', text: 'text-red-700', border: 'border-l-red-500' },
};

const STATUS_CFG: Record<TicketStatus, { bg: string; text: string; icon: React.ReactNode }> = {
  open:        { bg: 'bg-green-100', text: 'text-green-700', icon: <FiCircle className="w-3 h-3" /> },
  in_progress: { bg: 'bg-amber-100', text: 'text-amber-700', icon: <FiClock className="w-3 h-3" /> },
  resolved:    { bg: 'bg-emerald-100', text: 'text-emerald-700', icon: <FiCheckCircle className="w-3 h-3" /> },
  closed:      { bg: 'bg-slate-100', text: 'text-slate-600', icon: <FiX className="w-3 h-3" /> },
};

const KANBAN_COLUMNS: { key: TicketStatus; label: string; color: string }[] = [
  { key: 'open', label: 'Open', color: 'bg-green-500' },
  { key: 'in_progress', label: 'In Progress', color: 'bg-amber-500' },
  { key: 'resolved', label: 'Resolved', color: 'bg-emerald-500' },
  { key: 'closed', label: 'Closed', color: 'bg-slate-400' },
];

const EMPTY_FORM = {
  subject: '',
  description: '',
  priority: 'medium' as TicketPriority,
};

function formatDate(d: string): string {
  return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function ITTicketsPage() {
  useAuthStore();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/tickets?limit=100', { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load tickets');
      setTickets(data.tickets || []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load tickets';
      setLoadError(msg);
      toast.error(msg);
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(() => fetchTickets()); }, [fetchTickets]);

  const filtered = tickets.filter(t => {
    const q = search.toLowerCase();
    return t.subject.toLowerCase().includes(q) ||
      (t.requesterName || '').toLowerCase().includes(q) ||
      (t.assignedAgentName || '').toLowerCase().includes(q) ||
      t.ticketId.toLowerCase().includes(q);
  });

  const statCards = [
    { label: 'Open', value: tickets.filter(t => t.status === 'open').length, icon: <FiCircle className="w-5 h-5" />, color: 'text-green-600', bg: 'bg-green-50' },
    { label: 'In Progress', value: tickets.filter(t => t.status === 'in_progress').length, icon: <FiClock className="w-5 h-5" />, color: 'text-amber-600', bg: 'bg-amber-50' },
    { label: 'Resolved', value: tickets.filter(t => t.status === 'resolved').length, icon: <FiCheckCircle className="w-5 h-5" />, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: 'Critical', value: tickets.filter(t => t.priority === 'critical').length, icon: <FiAlertTriangle className="w-5 h-5" />, color: 'text-red-600', bg: 'bg-red-50' },
  ];

  function openAdd() { setForm(EMPTY_FORM); setShowForm(true); }
  function closeForm() { setShowForm(false); }

  async function handleSave() {
    if (!form.subject || !form.description) { toast.error('Subject and description are required'); return; }
    try {
      setSaving(true);
      const res = await fetch('/api/tickets', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ subject: form.subject, description: form.description, priority: form.priority }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create ticket');
      toast.success(`Ticket ${data.ticket?.ticketId || 'created'} submitted`);
      closeForm();
      fetchTickets();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to create ticket');
    } finally { setSaving(false); }
  }

  async function moveTicket(id: string, newStatus: TicketStatus) {
    setMovingId(id);
    try {
      const res = await fetch(`/api/tickets/${id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to move ticket to ${newStatus}`);
      toast.success(`Ticket moved to ${newStatus.replace('_', ' ')}`);
      fetchTickets();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : `Failed to move ticket to ${newStatus}`);
    } finally { setMovingId(null); }
  }

  async function deleteTicket(id: string) {
    try {
      const res = await fetch(`/api/tickets/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete ticket');
      toast.success('Ticket deleted');
      fetchTickets();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete ticket');
    }
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-thb-text-primary">IT Support Tickets</h1>
          <p className="text-sm text-thb-text-secondary mt-1">Track and manage IT support requests</p>
        </div>
        <button onClick={openAdd} className="inline-flex items-center gap-2 px-4 py-2 bg-thb-primary text-white rounded-lg text-sm font-medium hover:opacity-90 transition">
          <FiPlus className="w-4 h-4" /> New Ticket
        </button>
      </div>

      {/* Stat Cards — real counts from the ticket engine */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {statCards.map(s => (
          <div key={s.label} className="thb-card p-4">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-lg ${s.bg} ${s.color}`}>{s.icon}</div>
              <div><p className="text-2xl font-bold text-thb-text-primary">{s.value}</p><p className="text-xs text-thb-text-muted">{s.label}</p></div>
            </div>
          </div>
        ))}
      </div>

      {/* Search & View Toggle */}
      <div className="thb-card p-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-thb-text-muted w-4 h-4" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tickets, requesters, assignees..." className="w-full pl-9 pr-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
          </div>
          <div className="flex gap-1 bg-slate-100 rounded-lg p-0.5">
            <button onClick={() => setViewMode('kanban')} className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${viewMode === 'kanban' ? 'bg-white text-thb-text-primary shadow-sm' : 'text-thb-text-muted'}`}>Kanban</button>
            <button onClick={() => setViewMode('list')} className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${viewMode === 'list' ? 'bg-white text-thb-text-primary shadow-sm' : 'text-thb-text-muted'}`}>List</button>
          </div>
        </div>
      </div>

      {/* Load error */}
      {loadError && !loading && (
        <div className="thb-card p-6 text-center">
          <FiAlertTriangle className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-thb-text-secondary font-medium">Couldn&apos;t load tickets</p>
          <p className="text-sm text-thb-text-muted mt-1">{loadError}</p>
          <button onClick={() => fetchTickets()} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-thb-primary text-white hover:opacity-90">
            Try again
          </button>
        </div>
      )}

      {/* Add Ticket Form */}
      {showForm && (
        <div className="thb-card p-4 md:p-6 border-l-4 border-l-thb-primary animate-fade-in">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-thb-text-primary">New Ticket</h3>
            <button onClick={closeForm} className="p-1 hover:bg-slate-100 rounded"><FiX className="w-4 h-4 text-thb-text-muted" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            <div className="sm:col-span-2 md:col-span-3">
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Subject <span className="text-red-500 font-bold">*</span></label>
              <input value={form.subject} onChange={e => setForm(p => ({ ...p, subject: e.target.value }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div className="sm:col-span-2 md:col-span-3">
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Description <span className="text-red-500 font-bold">*</span></label>
              <textarea rows={3} value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="What is happening, where, and since when?" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Priority</label>
              <select value={form.priority} onChange={e => setForm(p => ({ ...p, priority: e.target.value as TicketPriority }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select>
            </div>
            <div className="sm:col-span-2 text-xs text-thb-text-muted self-end">
              Tickets are raised under your account; assignment and categorisation are handled by the ticket engine.
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={handleSave} disabled={saving} className="px-4 py-2 bg-thb-primary text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50">{saving ? 'Submitting...' : 'Create Ticket'}</button>
            <button onClick={closeForm} className="px-4 py-2 border border-thb-border rounded-lg text-sm text-thb-text-secondary hover:bg-slate-50">Cancel</button>
          </div>
        </div>
      )}

      {/* Kanban View */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="thb-card p-4 animate-pulse"><div className="h-4 bg-slate-200 rounded w-1/2 mb-3" /><div className="space-y-2">{Array.from({ length: 2 }).map((_, j) => <div key={j} className="h-20 bg-slate-100 rounded" />)}</div></div>)}</div>
      ) : viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {KANBAN_COLUMNS.map(col => {
            const colTickets = filtered.filter(t => t.status === col.key);
            return (
              <div key={col.key} className="space-y-3">
                <div className="flex items-center gap-2 mb-1">
                  <div className={`w-2 h-2 rounded-full ${col.color}`} />
                  <h3 className="text-sm font-semibold text-thb-text-primary">{col.label}</h3>
                  <span className="text-xs text-thb-text-muted">({colTickets.length})</span>
                </div>
                <div className="space-y-2 max-h-[calc(100vh-380px)] overflow-y-auto">
                  {colTickets.map(t => {
                    const pc = PRIORITY_CFG[t.priority] || PRIORITY_CFG.low;
                    return (
                      <div key={t.id} className={`thb-card border-l-4 ${pc.border} p-3 thb-card-hover`}>
                        <div className="flex items-start justify-between mb-1">
                          <span className="text-[10px] font-mono text-thb-text-muted">{t.ticketId}</span>
                          <button onClick={() => deleteTicket(t.id)} className="p-0.5 hover:bg-red-50 rounded"><FiX className="w-3 h-3 text-thb-text-muted hover:text-red-500" /></button>
                        </div>
                        <h4 className="text-xs font-medium text-thb-text-primary mb-2 line-clamp-2">{t.subject}</h4>
                        <div className="flex flex-wrap gap-1 mb-2">
                          <span className={`thb-badge ${pc.bg} ${pc.text}`}>{t.priority}</span>
                          {t.category && <span className="thb-badge bg-slate-100 text-slate-600">{t.category}</span>}
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-thb-text-muted">
                          <span className="flex items-center gap-1"><FiUser className="w-3 h-3" />{t.assignedAgentName || 'Unassigned'}</span>
                          <span>{formatDate(t.createdAt)}</span>
                        </div>
                        {/* Quick move buttons */}
                        <div className="flex gap-1 mt-2 pt-2 border-t border-thb-border">
                          {KANBAN_COLUMNS.filter(c => c.key !== t.status).slice(0, 3).map(c => (
                            <button key={c.key} onClick={() => moveTicket(t.id, c.key)} disabled={movingId === t.id} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-50 text-thb-text-muted hover:bg-slate-100 hover:text-thb-text-primary transition disabled:opacity-50">
                              → {c.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {colTickets.length === 0 && <div className="text-xs text-thb-text-muted text-center py-6">No tickets</div>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List View */
        <div className="space-y-2">
          {filtered.map(t => {
            const pc = PRIORITY_CFG[t.priority] || PRIORITY_CFG.low;
            const sc = STATUS_CFG[t.status] || STATUS_CFG.open;
            return (
              <div key={t.id} className="thb-card thb-card-hover p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className={`w-1 h-10 rounded-full ${pc.border.replace('border-l-', 'bg-')}`} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono text-thb-text-muted">{t.ticketId}</span>
                      <h4 className="text-sm font-medium text-thb-text-primary truncate">{t.subject}</h4>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-1.5 text-xs text-thb-text-secondary">
                      <span className="flex items-center gap-1"><FiUser className="w-3 h-3" />{t.requesterName || '—'}</span>
                      <span>→ {t.assignedAgentName || 'Unassigned'}</span>
                      <span className="flex items-center gap-1"><FiClock className="w-3 h-3" />{formatDate(t.createdAt)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`thb-badge ${pc.bg} ${pc.text}`}>{t.priority}</span>
                  <span className={`thb-badge flex items-center gap-1 ${sc.bg} ${sc.text}`}>{sc.icon}{t.status.replace('_', ' ')}</span>
                  {t.category && <span className="thb-badge bg-slate-100 text-slate-600">{t.category}</span>}
                  <button onClick={() => deleteTicket(t.id)} className="p-1 hover:bg-red-50 rounded"><FiX className="w-3.5 h-3.5 text-thb-text-muted hover:text-red-500" /></button>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && !loading && (
            <div className="thb-card py-12 text-center">
              <FiAlertTriangle className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No tickets found</p>
              <p className="text-sm text-thb-text-muted mt-1">
                {search ? 'Try adjusting your search' : 'No support tickets exist yet — raise one to get started'}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
