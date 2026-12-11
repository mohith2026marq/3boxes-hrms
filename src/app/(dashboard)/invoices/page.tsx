'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  FiFileText, FiPlus, FiDownload, FiSearch, FiEye, FiEdit2,
  FiSend, FiTrash2, FiX, FiCheck, FiChevronLeft, FiChevronRight,
  FiClock, FiAlertCircle, FiFilter, FiCopy, FiMoreVertical, FiDollarSign,
} from 'react-icons/fi';
import toast from 'react-hot-toast';
import { formatCurrency } from '@/lib/currency';
import { sanitizeSearch } from '@/lib/validators';
import { getAuthHeaders } from '@/lib/token-storage';

/* W2B-ACCOUNTS / Fix 2 — the invoice list is now wired to the REAL invoice
   engine (/api/invoices). Response contract (src/app/api/invoices/route.ts):
     GET  /api/invoices?page&limit&status&search&clientId&dateFrom&dateTo
          → { invoices: InvoiceRow[], pagination: { page, limit, total, totalPages } }
     POST /api/invoices            → creates a draft invoice (companyId required)
     PATCH /api/invoices/[id]      → status transitions (send / mark paid / cancel)
     DELETE /api/invoices/[id]     → draft invoices only
     POST /api/invoices/[id]/line-items → manual line items (draft only)
   Rows navigate to the real detail page /invoices/[id]. The mock arrays and
   the inline fake detail view were removed; counts come from real per-status
   totals; money totals shown are clearly scoped to the current page. */

/* ── Helpers ── */
function formatDate(d: string | null | undefined) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function getStatusBadge(status: string) {
  const map: Record<string, string> = {
    draft: 'bg-slate-100 text-slate-600 thb-badge',
    sent: 'thb-badge thb-badge-info',
    paid: 'thb-badge thb-badge-success',
    overdue: 'thb-badge thb-badge-error',
    partial: 'thb-badge thb-badge-warning',
    issued: 'thb-badge thb-badge-info',
    cancelled: 'bg-slate-200 text-slate-500 thb-badge',
    disputed: 'thb-badge thb-badge-error',
  };
  return map[status] || 'bg-slate-100 text-slate-600 thb-badge';
}

function formatStatus(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ');
}

/* ── Types (API contract) ── */
interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  status: string;
  currency: string;
  taxRate: number;
  totalAmount: number;
  issueDate: string | null;
  dueDate: string | null;
  client: { id: string; name: string } | null;
  project: { id: string; name: string } | null;
  company: { id: string; name: string } | null;
  _count: { lineItems: number };
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const STATUS_TABS = [
  { key: '', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'sent', label: 'Sent' },
  { key: 'paid', label: 'Paid' },
  { key: 'overdue', label: 'Overdue' },
];

const AVATAR_COLORS: Record<string, string> = {
  AC: 'bg-green-100 text-green-700',
  TS: 'bg-teal-100 text-teal-700',
  GF: 'bg-amber-100 text-amber-700',
  MW: 'bg-pink-100 text-pink-700',
  HP: 'bg-emerald-100 text-emerald-700',
  RM: 'bg-orange-100 text-orange-700',
  DS: 'bg-cyan-100 text-cyan-700',
  EL: 'bg-rose-100 text-rose-700',
};

function initialsOf(name: string | null | undefined): string {
  if (!name) return '—';
  return name.split(' ').filter(Boolean).map(w => w[0]).join('').substring(0, 2).toUpperCase();
}

/* ── Component ── */
export default function InvoicesPage() {
  const router = useRouter();

  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [tabCounts, setTabCounts] = useState<Record<string, number>>({});
  const [clientOptions, setClientOptions] = useState<{ id: string; name: string }[]>([]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [actionMenuOpen, setActionMenuOpen] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [sendingAction, setSendingAction] = useState(false);

  /* Debounce the search box so we hit the API params, not every keystroke */
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(t);
  }, [searchQuery]);

  /* ── Data fetching ── */
  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '20');
      if (statusFilter) params.set('status', statusFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (clientFilter) params.set('clientId', clientFilter);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);

      const res = await fetch(`/api/invoices?${params.toString()}`, { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load invoices');
      setInvoices(data.invoices || []);
      setPagination(data.pagination || { page, limit: 20, total: 0, totalPages: 0 });
      setSelectedIds(new Set());
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load invoices';
      setLoadError(msg);
      toast.error(msg);
      setInvoices([]);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, debouncedSearch, clientFilter, dateFrom, dateTo]);

  useEffect(() => { queueMicrotask(() => { fetchInvoices(); }); }, [fetchInvoices]);

  /* Real per-status totals (global, from the API's pagination.total) */
  const fetchTabCounts = useCallback(async () => {
    try {
      const statuses = ['', 'draft', 'sent', 'paid', 'overdue', 'partial'];
      const results = await Promise.all(
        statuses.map(async (s) => {
          const params = new URLSearchParams({ limit: '1' });
          if (s) params.set('status', s);
          const res = await fetch(`/api/invoices?${params.toString()}`, { headers: getAuthHeaders() });
          if (!res.ok) return [s, 0] as const;
          const data = await res.json();
          return [s, data.pagination?.total ?? 0] as const;
        })
      );
      const counts: Record<string, number> = {};
      results.forEach(([s, n]) => { counts[s] = n; });
      setTabCounts(counts);
    } catch {
      /* counts are supplementary — the list itself reports errors */
    }
  }, []);

  useEffect(() => { queueMicrotask(() => { fetchTabCounts(); }); }, [fetchTabCounts]);

  /* Client filter options — real clients from the invoicing engine's world */
  useEffect(() => {
    queueMicrotask(async () => {
      try {
        const res = await fetch('/api/clients?limit=100', { headers: getAuthHeaders() });
        if (res.ok) {
          const data = await res.json();
          setClientOptions((data.clients || []).map((c: { id: string; name: string }) => ({ id: c.id, name: c.name })));
        }
      } catch { /* filter stays empty */ }
    });
  }, []);

  /* Stats — real global counts from the API */
  const stats = useMemo(() => ({
    total: tabCounts[''] ?? pagination.total,
    paid: tabCounts['paid'] ?? 0,
    pending: (tabCounts['sent'] ?? 0) + (tabCounts['partial'] ?? 0),
    overdue: tabCounts['overdue'] ?? 0,
  }), [tabCounts, pagination.total]);

  /* Handlers */
  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedIds(next);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === invoices.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(invoices.map(i => i.id)));
    }
  };

  const openInvoice = (id: string) => {
    router.push(`/invoices/${id}`);
  };

  const patchStatus = async (id: string, newStatus: string) => {
    setSendingAction(true);
    try {
      const res = await fetch(`/api/invoices/${id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to mark as ${newStatus}`);
      toast.success(`Invoice marked as ${newStatus}`);
      await fetchInvoices();
      await fetchTabCounts();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : `Failed to mark as ${newStatus}`);
    } finally {
      setSendingAction(false);
      setActionMenuOpen(null);
    }
  };

  const handleDelete = async (id: string) => {
    setSendingAction(true);
    try {
      const res = await fetch(`/api/invoices/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete invoice');
      toast.success('Draft invoice deleted');
      await fetchInvoices();
      await fetchTabCounts();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete invoice');
    } finally {
      setSendingAction(false);
      setActionMenuOpen(null);
    }
  };

  const handleDuplicate = async (inv: InvoiceRow) => {
    setSendingAction(true);
    setActionMenuOpen(null);
    try {
      /* Copy the source invoice's line items over a fresh draft via the real engine */
      const detailRes = await fetch(`/api/invoices/${inv.id}`, { headers: getAuthHeaders() });
      const detailData = await detailRes.json();
      if (!detailRes.ok) throw new Error(detailData.error || 'Failed to load invoice lines');

      const createRes = await fetch('/api/invoices', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          companyId: inv.company?.id,
          clientId: inv.client?.id || undefined,
          projectId: inv.project?.id || undefined,
          currency: inv.currency,
          taxRate: inv.taxRate,
          notes: detailData.invoice?.notes || undefined,
        }),
      });
      const created = await createRes.json();
      if (!createRes.ok) throw new Error(created.error || 'Failed to create duplicate');
      const newId: string = created.invoice.id;

      const lines = detailData.invoice?.lineItems || [];
      for (const li of lines) {
        await fetch(`/api/invoices/${newId}/line-items`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            description: li.description,
            quantity: li.quantity,
            rate: li.rate,
            taxable: li.taxable,
            date: li.date || undefined,
          }),
        });
      }
      toast.success(`Duplicated as ${created.invoice.invoiceNumber} (draft)`);
      await fetchInvoices();
      await fetchTabCounts();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to duplicate invoice');
    } finally {
      setSendingAction(false);
    }
  };

  const handleBulkSend = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    let sent = 0;
    let failed = 0;
    setSendingAction(true);
    for (const id of ids) {
      try {
        const res = await fetch(`/api/invoices/${id}`, {
          method: 'PATCH',
          headers: getAuthHeaders(),
          body: JSON.stringify({ status: 'sent' }),
        });
        if (res.ok) sent++; else failed++;
      } catch { failed++; }
    }
    setSendingAction(false);
    if (failed === 0) toast.success(`${sent} invoice${sent > 1 ? 's' : ''} sent`);
    else toast.error(`${sent} sent, ${failed} failed (only drafts / non-terminal invoices can be sent)`);
    await fetchInvoices();
    await fetchTabCounts();
  };

  /* Create invoice form */
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!showCreateModal) return;
    queueMicrotask(async () => {
      try {
        const res = await fetch('/api/companies', { headers: getAuthHeaders() });
        if (res.ok) {
          const data = await res.json();
          setCompanies((data.companies || []).map((c: { id: string; name: string }) => ({ id: c.id, name: c.name })));
        }
      } catch { /* form shows "no companies" honestly */ }
    });
  }, [showCreateModal]);

  const [createForm, setCreateForm] = useState({
    companyId: '',
    clientId: '',
    currency: 'INR',
    issueDate: new Date().toISOString().split('T')[0],
    dueDate: '',
    taxRate: 0,
    notes: '',
  });
  const [createItems, setCreateItems] = useState([
    { description: '', quantity: 1, rate: 0 },
  ]);
  const [creating, setCreating] = useState(false);

  const createSubtotal = createItems.reduce((s, it) => s + it.quantity * it.rate, 0);
  const createTax = createSubtotal * (createForm.taxRate / 100);
  const createTotal = createSubtotal + createTax;

  const handleCreateSubmit = async () => {
    if (!createForm.companyId) { toast.error('Please select a company'); return; }
    const items = createItems.filter(it => it.description.trim());
    if (items.length === 0) { toast.error('Add at least one line item with a description'); return; }
    setCreating(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          companyId: createForm.companyId,
          clientId: createForm.clientId || undefined,
          currency: createForm.currency,
          taxRate: createForm.taxRate,
          issueDate: createForm.issueDate,
          dueDate: createForm.dueDate || undefined,
          notes: createForm.notes || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create invoice');
      const newId: string = data.invoice.id;

      for (const it of items) {
        const lineRes = await fetch(`/api/invoices/${newId}/line-items`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ description: it.description, quantity: it.quantity, rate: it.rate }),
        });
        if (!lineRes.ok) {
          const lineErr = await lineRes.json().catch(() => ({}));
          throw new Error(lineErr.error || 'Failed to add line item');
        }
      }

      toast.success(`Draft ${data.invoice.invoiceNumber} created`);
      setShowCreateModal(false);
      setCreateForm({ companyId: '', clientId: '', currency: 'INR', issueDate: new Date().toISOString().split('T')[0], dueDate: '', taxRate: 0, notes: '' });
      setCreateItems([{ description: '', quantity: 1, rate: 0 }]);
      await fetchInvoices();
      await fetchTabCounts();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to create invoice');
    } finally {
      setCreating(false);
    }
  };

  const filtersActive = statusFilter || debouncedSearch || clientFilter || dateFrom || dateTo;

  /* Main list view */
  return (
    <div className="p-6 space-y-6">
      {/* ─── Header ─── */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-thb-text-primary flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-green-50 flex items-center justify-center">
              <FiFileText className="w-5 h-5 text-green-600" />
            </div>
            Invoices
          </h1>
          <p className="text-sm text-thb-text-secondary mt-1.5 ml-11.5">
            Create, send, and track client invoices. Manage billing cycles and payment collections.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            disabled
            title="Invoice PDF export is not available yet"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-thb-border text-thb-text-secondary opacity-60 cursor-not-allowed"
          >
            <FiDownload className="w-4 h-4" /> Export
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-thb-primary text-white hover:bg-thb-primary-dark shadow-sm transition-colors"
          >
            <FiPlus className="w-4 h-4" /> Create Invoice
          </button>
        </div>
      </div>

      {/* ─── Stats Row (real global counts from the API) ─── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="thb-card p-5 thb-card-hover">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-thb-text-muted">Total Invoices</span>
            <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center">
              <FiFileText className="w-4 h-4 text-slate-500" />
            </div>
          </div>
          <p className="text-2xl font-bold text-thb-text-primary">{stats.total}</p>
          <p className="text-xs text-thb-text-muted mt-1">All time</p>
        </div>
        <div className="thb-card p-5 thb-card-hover">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-thb-text-muted">Paid</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 flex items-center justify-center">
              <FiDollarSign className="w-4 h-4 text-emerald-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-emerald-600">{stats.paid}</p>
          <p className="text-xs text-thb-text-muted mt-1">invoices</p>
        </div>
        <div className="thb-card p-5 thb-card-hover">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-thb-text-muted">Pending</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center">
              <FiClock className="w-4 h-4 text-amber-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-amber-600">{stats.pending}</p>
          <p className="text-xs text-thb-text-muted mt-1">sent or partially paid</p>
        </div>
        <div className="thb-card p-5 thb-card-hover">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-thb-text-muted">Overdue</span>
            <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center">
              <FiAlertCircle className="w-4 h-4 text-red-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-red-600">{stats.overdue}</p>
          <p className="text-xs text-thb-text-muted mt-1">invoices</p>
        </div>
      </div>

      {/* ─── Filter Bar ─── */}
      <div className="thb-card">
        {/* Status Tabs */}
        <div className="flex items-center gap-1 border-b border-thb-border px-4 overflow-x-auto">
          {STATUS_TABS.map(tab => (
            <button
              key={tab.key || 'all'}
              onClick={() => { setStatusFilter(tab.key); setPage(1); }}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                statusFilter === tab.key
                  ? 'border-thb-primary text-thb-primary'
                  : 'border-transparent text-thb-text-secondary hover:text-thb-text-primary'
              }`}
            >
              {tab.label}
              <span className={`text-xs px-1.5 py-0.5 rounded-full ${
                statusFilter === tab.key ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-thb-text-muted'
              }`}>
                {tabCounts[tab.key] ?? 0}
              </span>
            </button>
          ))}
        </div>

        {/* Search & Filters */}
        <div className="px-4 py-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-thb-text-muted" />
            <input
              type="text"
              placeholder="Search by invoice # or notes..."
              value={searchQuery}
              onChange={e => { setSearchQuery(sanitizeSearch(e.target.value)); setPage(1); }}
              className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary transition-colors bg-white"
            />
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border transition-colors ${
              showFilters ? 'border-thb-primary bg-green-50 text-thb-primary' : 'border-thb-border text-thb-text-secondary hover:bg-slate-50'
            }`}
          >
            <FiFilter className="w-4 h-4" /> Filters
            {(clientFilter || dateFrom || dateTo) && (
              <span className="w-2 h-2 rounded-full bg-thb-primary" />
            )}
          </button>
        </div>

        {/* Expanded Filters */}
        {showFilters && (
          <div className="px-4 pb-4 pt-1 border-t border-thb-border bg-slate-50/50 animate-fade-in">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">Client</label>
                <select
                  value={clientFilter}
                  onChange={e => { setClientFilter(e.target.value); setPage(1); }}
                  className="w-full px-3 py-2 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                >
                  <option value="">All Clients</option>
                  {clientOptions.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">Date From</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={e => { setDateFrom(e.target.value); setPage(1); }}
                  className="w-full px-3 py-2 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">Date To</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={e => { setDateTo(e.target.value); setPage(1); }}
                  className="w-full px-3 py-2 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                />
              </div>
            </div>
            {filtersActive && (
              <button
                onClick={() => { setClientFilter(''); setDateFrom(''); setDateTo(''); setStatusFilter(''); setSearchQuery(''); setDebouncedSearch(''); setPage(1); }}
                className="mt-3 text-xs font-medium text-thb-primary hover:text-thb-primary-dark transition-colors"
              >
                Clear all filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* ─── Load error ─── */}
      {loadError && !loading && (
        <div className="thb-card p-6 text-center">
          <FiAlertCircle className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-thb-text-secondary font-medium">Couldn&apos;t load invoices</p>
          <p className="text-sm text-thb-text-muted mt-1">{loadError}</p>
          <button onClick={() => fetchInvoices()} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-thb-primary text-white hover:bg-thb-primary-dark">
            Try again
          </button>
        </div>
      )}

      {/* ─── Invoices Table ─── */}
      <div className="thb-card overflow-hidden">
        {/* Bulk Actions Bar */}
        {selectedIds.size > 0 && (
          <div className="px-4 py-2.5 bg-green-50 border-b border-green-100 flex items-center justify-between animate-fade-in">
            <span className="text-sm font-medium text-green-700">
              {selectedIds.size} invoice{selectedIds.size > 1 ? 's' : ''} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleBulkSend}
                disabled={sendingAction}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-white text-green-700 border border-green-200 hover:bg-green-50 transition-colors disabled:opacity-50"
              >
                <FiSend className="w-3.5 h-3.5" /> Send Selected
              </button>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                <FiX className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50/80 border-b border-thb-border">
                <th className="w-12 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.size === invoices.length && invoices.length > 0}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 rounded border-slate-300 text-thb-primary focus:ring-thb-primary/20 cursor-pointer"
                  />
                </th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-muted uppercase tracking-wider">Invoice #</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-muted uppercase tracking-wider">Client</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-muted uppercase tracking-wider">Invoice Date</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-muted uppercase tracking-wider">Due Date</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-thb-text-muted uppercase tracking-wider">Amount</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-muted uppercase tracking-wider">Status</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-thb-text-muted uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-thb-border">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="px-4 py-3.5"><div className="h-4 w-4 bg-slate-200 rounded" /></td>
                    <td className="px-4 py-3.5"><div className="h-3 w-24 bg-slate-200 rounded" /></td>
                    <td className="px-4 py-3.5"><div className="h-3 w-32 bg-slate-200 rounded" /></td>
                    <td className="px-4 py-3.5"><div className="h-3 w-20 bg-slate-200 rounded" /></td>
                    <td className="px-4 py-3.5"><div className="h-3 w-20 bg-slate-200 rounded" /></td>
                    <td className="px-4 py-3.5"><div className="h-3 w-16 bg-slate-200 rounded ml-auto" /></td>
                    <td className="px-4 py-3.5"><div className="h-5 w-16 bg-slate-200 rounded-full" /></td>
                    <td className="px-4 py-3.5"><div className="h-3 w-16 bg-slate-200 rounded ml-auto" /></td>
                  </tr>
                ))
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-16">
                    <div className="flex flex-col items-center gap-3">
                      <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center">
                        <FiFileText className="w-6 h-6 text-thb-text-muted" />
                      </div>
                      <p className="text-thb-text-secondary font-medium">No invoices found</p>
                      <p className="text-xs text-thb-text-muted">
                        {filtersActive ? 'Try adjusting your filters' : 'Create a draft invoice to get started'}
                      </p>
                      {!filtersActive && (
                        <button
                          onClick={() => setShowCreateModal(true)}
                          className="mt-2 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-thb-primary text-white hover:bg-thb-primary-dark transition-colors"
                        >
                          <FiPlus className="w-4 h-4" /> Create Invoice
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : invoices.map(inv => {
                const avatar = initialsOf(inv.client?.name);
                return (
                  <tr key={inv.id} onClick={() => openInvoice(inv.id)} className={`hover:bg-slate-50/50 transition-colors cursor-pointer ${selectedIds.has(inv.id) ? 'bg-green-50/30' : ''}`}>
                    {/* Checkbox */}
                    <td className="px-4 py-3.5" onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(inv.id)}
                        onChange={() => toggleSelect(inv.id)}
                        className="w-4 h-4 rounded border-slate-300 text-thb-primary focus:ring-thb-primary/20 cursor-pointer"
                      />
                    </td>
                    {/* Invoice # */}
                    <td className="px-4 py-3.5">
                      <button
                        onClick={e => { e.stopPropagation(); openInvoice(inv.id); }}
                        className="font-medium text-thb-primary hover:text-thb-primary-dark transition-colors hover:underline"
                      >
                        {inv.invoiceNumber}
                      </button>
                    </td>
                    {/* Client */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${AVATAR_COLORS[avatar] || 'bg-slate-100 text-slate-600'}`}>
                          {avatar}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-thb-text-primary truncate">{inv.client?.name || 'No client'}</p>
                          <p className="text-xs text-thb-text-muted truncate">{inv.project?.name || `${inv._count.lineItems} line item${inv._count.lineItems === 1 ? '' : 's'}`}</p>
                        </div>
                      </div>
                    </td>
                    {/* Invoice Date */}
                    <td className="px-4 py-3.5 text-thb-text-secondary">{formatDate(inv.issueDate)}</td>
                    {/* Due Date */}
                    <td className="px-4 py-3.5">
                      <span className={inv.status === 'overdue' ? 'text-red-600 font-medium' : 'text-thb-text-secondary'}>
                        {formatDate(inv.dueDate)}
                      </span>
                    </td>
                    {/* Amount */}
                    <td className="px-4 py-3.5 text-right">
                      <p className="font-semibold text-thb-text-primary">{formatCurrency(inv.totalAmount, inv.currency)}</p>
                    </td>
                    {/* Status */}
                    <td className="px-4 py-3.5">
                      <span className={getStatusBadge(inv.status)}>{formatStatus(inv.status)}</span>
                    </td>
                    {/* Actions */}
                    <td className="px-4 py-3.5" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => openInvoice(inv.id)}
                          className="p-1.5 text-thb-text-muted hover:text-thb-primary hover:bg-green-50 rounded-md transition-colors"
                          title="View"
                        >
                          <FiEye className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => openInvoice(inv.id)}
                          className="p-1.5 text-thb-text-muted hover:text-amber-600 hover:bg-amber-50 rounded-md transition-colors"
                          title="Edit"
                        >
                          <FiEdit2 className="w-4 h-4" />
                        </button>
                        {(inv.status === 'draft' || inv.status === 'issued') && (
                          <button
                            onClick={() => patchStatus(inv.id, 'sent')}
                            disabled={sendingAction}
                            className="p-1.5 text-thb-text-muted hover:text-green-600 hover:bg-green-50 rounded-md transition-colors"
                            title="Send"
                          >
                            <FiSend className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          disabled
                          title="Invoice PDF export is not available yet"
                          className="p-1.5 text-thb-text-muted opacity-40 cursor-not-allowed rounded-md"
                        >
                          <FiDownload className="w-4 h-4" />
                        </button>
                        {/* More Actions Dropdown */}
                        <div className="relative">
                          <button
                            onClick={() => setActionMenuOpen(actionMenuOpen === inv.id ? null : inv.id)}
                            className="p-1.5 text-thb-text-muted hover:text-thb-text-primary hover:bg-slate-100 rounded-md transition-colors"
                            title="More actions"
                          >
                            <FiMoreVertical className="w-4 h-4" />
                          </button>
                          {actionMenuOpen === inv.id && (
                            <div className="absolute right-0 top-full mt-1 w-44 bg-white rounded-lg shadow-lg border border-thb-border py-1 z-50 animate-fade-in">
                              <button
                                onClick={() => handleDuplicate(inv)}
                                disabled={sendingAction}
                                className="flex items-center gap-2 w-full px-3 py-2 text-sm text-thb-text-secondary hover:bg-slate-50 hover:text-thb-text-primary transition-colors"
                              >
                                <FiCopy className="w-3.5 h-3.5" /> Duplicate
                              </button>
                              {inv.status !== 'paid' && inv.status !== 'cancelled' && (
                                <button
                                  onClick={() => patchStatus(inv.id, 'paid')}
                                  disabled={sendingAction}
                                  className="flex items-center gap-2 w-full px-3 py-2 text-sm text-emerald-600 hover:bg-emerald-50 transition-colors"
                                >
                                  <FiCheck className="w-3.5 h-3.5" /> Mark as Paid
                                </button>
                              )}
                              {inv.status === 'draft' && (
                                <button
                                  onClick={() => handleDelete(inv.id)}
                                  disabled={sendingAction}
                                  className="flex items-center gap-2 w-full px-3 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                                >
                                  <FiTrash2 className="w-3.5 h-3.5" /> Delete
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Table Footer — pagination + honest page-scoped total */}
        {!loading && invoices.length > 0 && (
          <div className="px-4 py-3 border-t border-thb-border bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-2">
            <p className="text-xs text-thb-text-muted">
              Showing {invoices.length} of {pagination.total} invoices
            </p>
            <div className="flex items-center gap-1">
              <span className="text-xs text-thb-text-muted mr-2">
                Page total (this page): <strong className="text-thb-text-primary">{formatCurrency(invoices.reduce((s, i) => s + i.totalAmount, 0), invoices[0]?.currency || 'INR')}</strong>
              </span>
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={pagination.page <= 1}
                className="p-1.5 text-thb-text-muted hover:text-thb-text-primary hover:bg-slate-100 rounded-md disabled:opacity-40 disabled:cursor-not-allowed"
                title="Previous page"
              >
                <FiChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs text-thb-text-muted px-1">
                {pagination.page}{pagination.totalPages ? ` / ${pagination.totalPages}` : ''}
              </span>
              <button
                onClick={() => setPage(p => p + 1)}
                disabled={pagination.totalPages <= pagination.page}
                className="p-1.5 text-thb-text-muted hover:text-thb-text-primary hover:bg-slate-100 rounded-md disabled:opacity-40 disabled:cursor-not-allowed"
                title="Next page"
              >
                <FiChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ─── Create Invoice Modal ─── */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowCreateModal(false)}>
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto animate-slide-in-up"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-thb-border sticky top-0 bg-white z-10 rounded-t-2xl">
              <div>
                <h2 className="text-lg font-semibold text-thb-text-primary flex items-center gap-2">
                  <FiPlus className="w-5 h-5 text-thb-primary" /> Create New Invoice
                </h2>
                <p className="text-xs text-thb-text-muted mt-0.5">Creates a draft invoice via the invoicing engine</p>
              </div>
              <button onClick={() => setShowCreateModal(false)} className="p-2 hover:bg-slate-100 rounded-lg text-thb-text-muted hover:text-thb-text-primary transition-colors">
                <FiX className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-5">
              {/* Company & Client */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">
                    Company <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={createForm.companyId}
                    onChange={e => setCreateForm({ ...createForm, companyId: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                  >
                    <option value="">Select company...</option>
                    {companies.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  {companies.length === 0 && (
                    <p className="text-xs text-thb-text-muted mt-1">No companies available yet — create one under Company settings first.</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">Client</label>
                  <select
                    value={createForm.clientId}
                    onChange={e => setCreateForm({ ...createForm, clientId: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                  >
                    <option value="">No client</option>
                    {clientOptions.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Dates & Currency */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">Issue Date</label>
                  <input
                    type="date"
                    value={createForm.issueDate}
                    onChange={e => setCreateForm({ ...createForm, issueDate: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">Due Date</label>
                  <input
                    type="date"
                    value={createForm.dueDate}
                    onChange={e => setCreateForm({ ...createForm, dueDate: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">Currency</label>
                  <select
                    value={createForm.currency}
                    onChange={e => setCreateForm({ ...createForm, currency: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="SGD">SGD (S$)</option>
                    <option value="AED">AED (د.إ)</option>
                  </select>
                </div>
              </div>

              {/* Line Items */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-thb-text-primary">Line Items</h3>
                  <button
                    onClick={() => setCreateItems([...createItems, { description: '', quantity: 1, rate: 0 }])}
                    className="inline-flex items-center gap-1 text-xs font-medium text-thb-primary hover:text-thb-primary-dark transition-colors"
                  >
                    <FiPlus className="w-3.5 h-3.5" /> Add Item
                  </button>
                </div>
                <div className="space-y-2">
                  {/* Header */}
                  <div className="grid grid-cols-12 gap-2 px-2">
                    <div className="col-span-5 text-xs font-medium text-thb-text-muted">Description</div>
                    <div className="col-span-2 text-xs font-medium text-thb-text-muted">Qty</div>
                    <div className="col-span-2 text-xs font-medium text-thb-text-muted">Rate</div>
                    <div className="col-span-2 text-xs font-medium text-thb-text-muted text-right">Amount</div>
                    <div className="col-span-1" />
                  </div>
                  {createItems.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-5">
                        <input
                          type="text"
                          placeholder="Item description"
                          value={item.description}
                          onChange={e => {
                            const next = [...createItems];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setCreateItems(next);
                          }}
                          className="w-full px-3 py-2 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={e => {
                            const next = [...createItems];
                            next[idx] = { ...next[idx], quantity: Number(e.target.value) || 0 };
                            setCreateItems(next);
                          }}
                          className="w-full px-3 py-2 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.rate}
                          onChange={e => {
                            const next = [...createItems];
                            next[idx] = { ...next[idx], rate: Number(e.target.value) || 0 };
                            setCreateItems(next);
                          }}
                          className="w-full px-3 py-2 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                        />
                      </div>
                      <div className="col-span-2 text-right text-sm font-medium text-thb-text-primary">
                        {formatCurrency(item.quantity * item.rate, createForm.currency)}
                      </div>
                      <div className="col-span-1 flex justify-center">
                        {createItems.length > 1 && (
                          <button
                            onClick={() => setCreateItems(createItems.filter((_, i) => i !== idx))}
                            className="p-1 text-thb-text-muted hover:text-red-500 hover:bg-red-50 rounded transition-colors"
                          >
                            <FiX className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Totals */}
                <div className="mt-4 pt-4 border-t border-thb-border">
                  <div className="max-w-sm ml-auto space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-thb-text-secondary">Subtotal</span>
                      <span className="text-thb-text-primary font-medium">{formatCurrency(createSubtotal, createForm.currency)}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-2">
                        <span className="text-thb-text-secondary">Tax</span>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          value={createForm.taxRate}
                          onChange={e => setCreateForm({ ...createForm, taxRate: Number(e.target.value) || 0 })}
                          className="w-16 px-2 py-1 rounded border border-thb-border text-xs text-center focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white"
                        />
                        <span className="text-xs text-thb-text-muted">%</span>
                      </div>
                      <span className="text-thb-text-primary font-medium">{formatCurrency(createTax, createForm.currency)}</span>
                    </div>
                    <div className="flex items-center justify-between text-base font-bold pt-2 border-t border-thb-border">
                      <span>Total</span>
                      <span>{formatCurrency(createTotal, createForm.currency)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1.5">Notes</label>
                <textarea
                  value={createForm.notes}
                  onChange={e => setCreateForm({ ...createForm, notes: e.target.value })}
                  rows={3}
                  placeholder="Additional notes or payment instructions..."
                  className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 focus:border-thb-primary bg-white resize-none"
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-3 p-5 border-t border-thb-border bg-slate-50/50 sticky bottom-0 rounded-b-2xl">
              <button
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2.5 text-sm font-medium rounded-lg border border-thb-border text-thb-text-secondary hover:bg-white hover:text-thb-text-primary transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateSubmit}
                disabled={!createForm.companyId || creating}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-thb-primary text-white hover:bg-thb-primary-dark shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <FiFileText className="w-4 h-4" /> {creating ? 'Creating...' : 'Create Draft Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Click-away for action menus */}
      {actionMenuOpen && (
        <div className="fixed inset-0 z-40" onClick={() => setActionMenuOpen(null)} />
      )}
    </div>
  );
}
