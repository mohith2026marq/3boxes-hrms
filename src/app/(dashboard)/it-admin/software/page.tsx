'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  FiPackage, FiSearch, FiPlus, FiX, FiEdit2,
  FiAlertTriangle, FiCalendar, FiBriefcase, FiTag,
} from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/authStore';
import { getAuthHeaders } from '@/lib/token-storage';

/* ================================================================
   Software License Management – 3Boxes HRMS IT Admin
   W2B-ACCOUNTS / Fix 4 — now backed by the REAL asset registry.
   Contract (src/app/api/assets/route.ts):
     GET    /api/assets?type=software → { assets, pagination }
            (filters category = 'software' — a free-form category on Asset)
     POST   /api/assets              → { asset } (name, assetTag, category)
     PATCH  /api/assets/[id]         → field updates
     DELETE /api/assets/[id]         → removes the asset
   The registry stores: name, brand (vendor), model (version), warranty/
   expiry date, status. It does NOT track seats, license type or utilization,
   so those fabricated numbers and the license pie chart were removed and
   replaced with an honest note — software entries are assets with
   category 'software'. */

interface Asset {
  id: string;
  name: string;
  assetTag: string;
  category: string;
  brand: string | null;
  model: string | null;
  status: string;
  warrantyExpiry: string | null;
  purchaseDate: string | null;
  notes: string | null;
}

const STATUS_CFG: Record<string, { bg: string; text: string }> = {
  available: { bg: 'bg-emerald-100', text: 'text-emerald-700' },
  assigned: { bg: 'bg-green-100', text: 'text-green-700' },
  maintenance: { bg: 'bg-amber-100', text: 'text-amber-700' },
  retired: { bg: 'bg-slate-100', text: 'text-slate-600' },
};

const EMPTY_FORM = {
  name: '',
  assetTag: '',
  brand: '',
  model: '',
  warrantyExpiry: '',
  notes: '',
};

function formatDate(d: string | null): string {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function getExpiringSoon(assets: Asset[]) {
  const now = Date.now();
  const thirtyDays = 30 * 24 * 60 * 60 * 1000;
  return assets.filter(s => {
    if (!s.warrantyExpiry) return false;
    const exp = new Date(s.warrantyExpiry).getTime();
    return exp > now && exp - now < thirtyDays;
  });
}

export default function SoftwareLicensePage() {
  useAuthStore();
  const [software, setSoftware] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Asset | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const fetchSoftware = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/assets?type=software&limit=100', { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load software');
      setSoftware(data.assets || []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load software';
      setLoadError(msg);
      toast.error(msg);
      setSoftware([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(() => fetchSoftware()); }, [fetchSoftware]);

  const filtered = software.filter(s => {
    const q = search.toLowerCase();
    return s.name.toLowerCase().includes(q) || (s.brand || '').toLowerCase().includes(q) || (s.model || '').toLowerCase().includes(q);
  });

  const expiringSoon = getExpiringSoon(software);
  const activeCount = software.filter(s => ['available', 'assigned'].includes(s.status)).length;
  const retiredCount = software.filter(s => s.status === 'retired').length;

  function openAdd() { setEditing(null); setForm(EMPTY_FORM); setShowForm(true); }
  function openEdit(s: Asset) {
    setEditing(s);
    setForm({
      name: s.name,
      assetTag: s.assetTag,
      brand: s.brand || '',
      model: s.model || '',
      warrantyExpiry: s.warrantyExpiry ? s.warrantyExpiry.split('T')[0] : '',
      notes: s.notes || '',
    });
    setShowForm(true);
  }
  function closeForm() { setShowForm(false); setEditing(null); }

  async function handleSave() {
    if (!form.name || !form.assetTag) { toast.error('Name and asset tag are required'); return; }
    try {
      setSaving(true);
      const payload: Record<string, unknown> = {
        name: form.name,
        brand: form.brand || null,
        model: form.model || null,
        warrantyExpiry: form.warrantyExpiry || null,
        notes: form.notes || null,
      };
      let res: Response;
      if (editing) {
        res = await fetch(`/api/assets/${editing.id}`, { method: 'PATCH', headers: getAuthHeaders(), body: JSON.stringify(payload) });
      } else {
        res = await fetch('/api/assets', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ ...payload, assetTag: form.assetTag, category: 'software', condition: 'new' }),
        });
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save software');
      toast.success(editing ? 'Software updated in the asset registry' : 'Software added to the asset registry (category: software)');
      closeForm();
      fetchSoftware();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to save software');
    } finally { setSaving(false); }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/assets/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete software');
      toast.success('Software removed from the asset registry');
      fetchSoftware();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete software');
    }
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-thb-text-primary">Software Licenses</h1>
          <p className="text-sm text-thb-text-secondary mt-1">Manage software licenses, usage, and renewals</p>
        </div>
        <button onClick={openAdd} className="inline-flex items-center gap-2 px-4 py-2 bg-thb-primary text-white rounded-lg text-sm font-medium hover:opacity-90 transition">
          <FiPlus className="w-4 h-4" /> Add Software
        </button>
      </div>

      {/* Stats — real counts from the asset registry */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="thb-card p-4"><div className="flex items-center gap-3"><div className="p-2 rounded-lg bg-green-50 text-thb-primary"><FiPackage /></div><div><p className="text-2xl font-bold text-thb-text-primary">{software.length}</p><p className="text-xs text-thb-text-muted">Total Software</p></div></div></div>
        <div className="thb-card p-4"><div className="flex items-center gap-3"><div className="p-2 rounded-lg bg-emerald-50 text-emerald-600"><FiBriefcase /></div><div><p className="text-2xl font-bold text-emerald-600">{activeCount}</p><p className="text-xs text-thb-text-muted">Active</p></div></div></div>
        <div className="thb-card p-4"><div className="flex items-center gap-3"><div className="p-2 rounded-lg bg-red-50 text-red-600"><FiAlertTriangle /></div><div><p className="text-2xl font-bold text-red-600">{retiredCount}</p><p className="text-xs text-thb-text-muted">Retired</p></div></div></div>
        <div className="thb-card p-4"><div className="flex items-center gap-3"><div className="p-2 rounded-lg bg-teal-50 text-teal-600"><FiCalendar /></div><div><p className="text-2xl font-bold text-thb-text-primary">{expiringSoon.length}</p><p className="text-xs text-thb-text-muted">Expiring in 30 days</p></div></div></div>
      </div>

      {/* Honest note: the registry does not track seats / license types */}
      <div className="thb-card p-4 border-l-4 border-l-amber-400">
        <div className="flex items-start gap-2">
          <FiTag className="w-4 h-4 text-amber-500 mt-0.5" />
          <p className="text-sm text-thb-text-secondary">
            Software licenses are tracked in the asset registry (category &quot;software&quot;). Seat counts,
            license types, and utilization are not stored by the registry yet, so they are not shown.
          </p>
        </div>
      </div>

      {/* Expiry Alerts — computed from real expiry dates */}
      {expiringSoon.length > 0 && (
        <div className="thb-card p-4 border-l-4 border-l-amber-400">
          <div className="flex items-center gap-2 mb-2"><FiAlertTriangle className="w-4 h-4 text-amber-500" /><h3 className="font-semibold text-sm text-thb-text-primary">Expiring Soon ({expiringSoon.length})</h3></div>
          <div className="flex flex-wrap gap-2">
            {expiringSoon.map(s => (
              <span key={s.id} className="thb-badge bg-amber-100 text-amber-700 flex items-center gap-1">
                <FiCalendar className="w-3 h-3" />{s.name} — {formatDate(s.warrantyExpiry)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Load error */}
      {loadError && !loading && (
        <div className="thb-card p-6 text-center">
          <FiAlertTriangle className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-thb-text-secondary font-medium">Couldn&apos;t load software</p>
          <p className="text-sm text-thb-text-muted mt-1">{loadError}</p>
          <button onClick={() => fetchSoftware()} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-thb-primary text-white hover:opacity-90">
            Try again
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* License tracking note — replaces the fabricated pie chart */}
        <div className="thb-card p-4 md:p-6 text-center">
          <h3 className="font-semibold text-thb-text-primary mb-3">License Distribution</h3>
          <FiPackage className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
          <p className="text-thb-text-secondary font-medium">No license-type data</p>
          <p className="text-xs text-thb-text-muted mt-1">
            Perpetual vs subscription counts are not tracked by the asset registry yet.
          </p>
        </div>

        {/* Software List */}
        <div className="lg:col-span-2">
          {/* Search */}
          <div className="thb-card p-4 mb-4">
            <div className="relative">
              <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-thb-text-muted w-4 h-4" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search software, vendor, or version..." className="w-full pl-9 pr-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
          </div>

          {/* Inline Form */}
          {showForm && (
            <div className="thb-card p-4 md:p-6 border-l-4 border-l-thb-primary mb-4 animate-fade-in">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-thb-text-primary">{editing ? 'Edit Software' : 'Add Software'}</h3>
                <button onClick={closeForm} className="p-1 hover:bg-slate-100 rounded"><FiX className="w-4 h-4 text-thb-text-muted" /></button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                <div><label className="text-xs font-medium text-thb-text-secondary mb-1 block">Name <span className="text-red-500 font-bold">*</span></label><input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" /></div>
                <div><label className="text-xs font-medium text-thb-text-secondary mb-1 block">Asset Tag <span className="text-red-500 font-bold">*</span></label><input value={form.assetTag} onChange={e => setForm(p => ({ ...p, assetTag: e.target.value }))} placeholder="e.g., SW-MS365" disabled={!!editing} title={editing ? 'Asset tag is the registry key and cannot be changed' : undefined} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 disabled:bg-slate-50 disabled:text-thb-text-muted" /></div>
                <div><label className="text-xs font-medium text-thb-text-secondary mb-1 block">Vendor</label><input value={form.brand} onChange={e => setForm(p => ({ ...p, brand: e.target.value }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" /></div>
                <div><label className="text-xs font-medium text-thb-text-secondary mb-1 block">Version</label><input value={form.model} onChange={e => setForm(p => ({ ...p, model: e.target.value }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" /></div>
                <div><label className="text-xs font-medium text-thb-text-secondary mb-1 block">License / Expiry Date</label><input type="date" value={form.warrantyExpiry} onChange={e => setForm(p => ({ ...p, warrantyExpiry: e.target.value }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" /></div>
                <div className="sm:col-span-2 md:col-span-3"><label className="text-xs font-medium text-thb-text-secondary mb-1 block">Notes</label><input value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="e.g., Renewal contact" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" /></div>
              </div>
              <div className="flex gap-2 mt-4">
                <button onClick={handleSave} disabled={saving} className="px-4 py-2 bg-thb-primary text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50">{saving ? 'Saving...' : editing ? 'Update' : 'Add'}</button>
                <button onClick={closeForm} className="px-4 py-2 border border-thb-border rounded-lg text-sm text-thb-text-secondary hover:bg-slate-50">Cancel</button>
              </div>
            </div>
          )}

          {/* List */}
          {loading ? (
            <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="thb-card p-5 animate-pulse"><div className="h-4 bg-slate-200 rounded w-1/3 mb-2" /><div className="h-3 bg-slate-200 rounded w-1/2" /></div>)}</div>
          ) : (
            <div className="space-y-3">
              {filtered.map(s => {
                const sc = STATUS_CFG[s.status] || STATUS_CFG.available;
                return (
                  <div key={s.id} className="thb-card thb-card-hover p-4 md:p-5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-2">
                          <h4 className="font-semibold text-sm text-thb-text-primary">{s.name}</h4>
                          <span className={`thb-badge ${sc.bg} ${sc.text}`}>{s.status.charAt(0).toUpperCase() + s.status.slice(1)}</span>
                          <span className="thb-badge bg-slate-100 text-slate-600">{s.assetTag}</span>
                        </div>
                        <p className="text-xs text-thb-text-muted mb-1">{s.brand || 'Unknown vendor'}{s.model ? ` · ${s.model}` : ''}</p>
                        {s.warrantyExpiry && (
                          <p className="text-xs text-thb-text-muted mt-2 flex items-center gap-1"><FiCalendar className="w-3 h-3" />License/expiry: {formatDate(s.warrantyExpiry)}</p>
                        )}
                        {s.notes && <p className="text-xs text-thb-text-secondary mt-1">{s.notes}</p>}
                      </div>
                      <div className="flex gap-1">
                        <button onClick={() => openEdit(s)} className="p-1.5 hover:bg-slate-100 rounded text-thb-text-muted hover:text-thb-primary"><FiEdit2 className="w-3.5 h-3.5" /></button>
                        <button onClick={() => handleDelete(s.id)} className="p-1.5 hover:bg-red-50 rounded text-thb-text-muted hover:text-red-500"><FiX className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                  </div>
                );
              })}
              {filtered.length === 0 && (
                <div className="thb-card py-12 text-center">
                  <FiPackage className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
                  <p className="text-thb-text-secondary font-medium">No software found</p>
                  <p className="text-sm text-thb-text-muted mt-1">
                    {search ? 'Try adjusting your search' : 'No software assets are registered yet — add your first license (category: software) to get started'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
