'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  FiWifi, FiServer, FiSearch,
  FiPlus, FiX, FiEdit2, FiMapPin, FiClock, FiActivity, FiTag,
} from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/authStore';
import { getAuthHeaders } from '@/lib/token-storage';

/* ================================================================
   Network Management – 3Boxes HRMS IT Admin
   W2B-ACCOUNTS / Fix 4 — now backed by the REAL asset registry.
   Contract (src/app/api/assets/route.ts):
     GET    /api/assets?type=network → { assets, pagination }
            (filters category = 'network' — a free-form category on Asset)
     POST   /api/assets              → { asset } (name, assetTag, category)
     PATCH  /api/assets/[id]         → field updates
     DELETE /api/assets/[id]         → removes the asset
   The registry stores: name, model, location, status, purchase date,
   warranty. It does NOT track IPs or live uptime, so those fabricated
   fields were dropped instead of invented; status badges map the registry's
   own status vocabulary (available / assigned / maintenance / retired). */

interface Asset {
  id: string;
  name: string;
  assetTag: string;
  category: string;
  model: string | null;
  status: string;
  location: string | null;
  purchaseDate: string | null;
  warrantyExpiry: string | null;
  notes: string | null;
}

/* Registry statuses shown in the network vocabulary */
function STATUS_CFG_OF(status: string): { bg: string; text: string; dot: string } {
  const map: Record<string, { bg: string; text: string; dot: string }> = {
    available: { bg: 'bg-emerald-100', text: 'text-emerald-700', dot: 'bg-emerald-500' },
    assigned: { bg: 'bg-green-100', text: 'text-green-700', dot: 'bg-emerald-500' },
    maintenance: { bg: 'bg-amber-100', text: 'text-amber-700', dot: 'bg-amber-500' },
    retired: { bg: 'bg-red-100', text: 'text-red-700', dot: 'bg-red-500' },
  };
  return map[status] || { bg: 'bg-slate-100', text: 'text-slate-600', dot: 'bg-slate-400' };
}

const EMPTY_FORM = {
  name: '',
  assetTag: '',
  model: '',
  location: '',
  notes: '',
};

function formatDate(d: string | null): string {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function NetworkManagementPage() {
  useAuthStore();
  const [devices, setDevices] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Asset | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const fetchDevices = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/assets?type=network&limit=100', { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load network devices');
      setDevices(data.assets || []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load network devices';
      setLoadError(msg);
      toast.error(msg);
      setDevices([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(() => fetchDevices()); }, [fetchDevices]);

  const filtered = devices.filter(d => {
    const q = search.toLowerCase();
    return d.name.toLowerCase().includes(q) ||
      (d.location || '').toLowerCase().includes(q) ||
      (d.model || '').toLowerCase().includes(q) ||
      (d.assetTag || '').toLowerCase().includes(q);
  });

  const onlineCount = devices.filter(d => ['available', 'assigned'].includes(d.status)).length;
  const maintenanceCount = devices.filter(d => d.status === 'maintenance').length;
  const retiredCount = devices.filter(d => d.status === 'retired').length;

  function openAdd() { setEditing(null); setForm(EMPTY_FORM); setShowForm(true); }
  function openEdit(d: Asset) {
    setEditing(d);
    setForm({ name: d.name, assetTag: d.assetTag, model: d.model || '', location: d.location || '', notes: d.notes || '' });
    setShowForm(true);
  }
  function closeForm() { setShowForm(false); setEditing(null); }

  async function handleSave() {
    if (!form.name || !form.assetTag) { toast.error('Device name and asset tag are required'); return; }
    try {
      setSaving(true);
      const payload: Record<string, unknown> = {
        name: form.name,
        model: form.model || null,
        location: form.location || null,
        notes: form.notes || null,
      };
      let res: Response;
      if (editing) {
        res = await fetch(`/api/assets/${editing.id}`, { method: 'PATCH', headers: getAuthHeaders(), body: JSON.stringify(payload) });
      } else {
        res = await fetch('/api/assets', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ ...payload, assetTag: form.assetTag, category: 'network', condition: 'new' }),
        });
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save network device');
      toast.success(editing ? 'Network device updated in the asset registry' : 'Network device added to the asset registry (category: network)');
      closeForm();
      fetchDevices();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to save network device');
    } finally { setSaving(false); }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/assets/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete network device');
      toast.success('Network device removed from the asset registry');
      fetchDevices();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete network device');
    }
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-thb-text-primary">Network Management</h1>
          <p className="text-sm text-thb-text-secondary mt-1">Monitor and manage network infrastructure devices</p>
        </div>
        <button onClick={openAdd} className="inline-flex items-center gap-2 px-4 py-2 bg-thb-primary text-white rounded-lg text-sm font-medium hover:opacity-90 transition">
          <FiPlus className="w-4 h-4" /> Add Device
        </button>
      </div>

      {/* Topology Summary Cards — real counts from the asset registry */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-50 text-thb-primary"><FiWifi /></div>
            <div><p className="text-2xl font-bold text-thb-text-primary">{devices.length}</p><p className="text-xs text-thb-text-muted">Total Devices</p></div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600"><FiActivity /></div>
            <div><p className="text-2xl font-bold text-emerald-600">{onlineCount}</p><p className="text-xs text-thb-text-muted">In Service</p></div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-50 text-amber-600"><FiActivity /></div>
            <div><p className="text-2xl font-bold text-amber-600">{maintenanceCount}</p><p className="text-xs text-thb-text-muted">Maintenance</p></div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-red-50 text-red-600"><FiActivity /></div>
            <div><p className="text-2xl font-bold text-red-600">{retiredCount}</p><p className="text-xs text-thb-text-muted">Retired</p></div>
          </div>
        </div>
      </div>

      {/* Honest note: the registry does not track IPs / live uptime */}
      <div className="thb-card p-4 border-l-4 border-l-amber-400">
        <div className="flex items-start gap-2">
          <FiTag className="w-4 h-4 text-amber-500 mt-0.5" />
          <p className="text-sm text-thb-text-secondary">
            Network devices are tracked in the asset registry (category &quot;network&quot;). Live IPs and
            uptime are not monitored by any backend yet, so they are not shown.
          </p>
        </div>
      </div>

      {/* Search */}
      <div className="thb-card p-4">
        <div className="relative">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-thb-text-muted w-4 h-4" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, location, model, or asset tag..." className="w-full pl-9 pr-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
        </div>
      </div>

      {/* Load error */}
      {loadError && !loading && (
        <div className="thb-card p-6 text-center">
          <FiWifi className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-thb-text-secondary font-medium">Couldn&apos;t load network devices</p>
          <p className="text-sm text-thb-text-muted mt-1">{loadError}</p>
          <button onClick={() => fetchDevices()} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-thb-primary text-white hover:opacity-90">
            Try again
          </button>
        </div>
      )}

      {/* Add/Edit Form */}
      {showForm && (
        <div className="thb-card p-4 md:p-6 border-l-4 border-l-thb-primary animate-fade-in">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-thb-text-primary">{editing ? 'Edit Network Device' : 'Add Network Device'}</h3>
            <button onClick={closeForm} className="p-1 hover:bg-slate-100 rounded"><FiX className="w-4 h-4 text-thb-text-muted" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Device Name <span className="text-red-500 font-bold">*</span></label>
              <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="e.g., Core Switch SW-1" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Asset Tag <span className="text-red-500 font-bold">*</span></label>
              <input value={form.assetTag} onChange={e => setForm(p => ({ ...p, assetTag: e.target.value }))} placeholder="e.g., NET-SW-01" disabled={!!editing} title={editing ? 'Asset tag is the registry key and cannot be changed' : undefined} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 disabled:bg-slate-50 disabled:text-thb-text-muted" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Model</label>
              <input value={form.model} onChange={e => setForm(p => ({ ...p, model: e.target.value }))} placeholder="e.g., Catalyst 9300" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Location</label>
              <input value={form.location} onChange={e => setForm(p => ({ ...p, location: e.target.value }))} placeholder="e.g., Server Room A" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Notes</label>
              <input value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="e.g., Management VLAN, contact" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={handleSave} disabled={saving} className="px-4 py-2 bg-thb-primary text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50">{saving ? 'Saving...' : editing ? 'Update' : 'Add'} Device</button>
            <button onClick={closeForm} className="px-4 py-2 border border-thb-border rounded-lg text-sm text-thb-text-secondary hover:bg-slate-50">Cancel</button>
          </div>
        </div>
      )}

      {/* Network Device List */}
      {loading ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="thb-card p-5 animate-pulse"><div className="h-4 bg-slate-200 rounded w-1/3 mb-2" /><div className="h-3 bg-slate-200 rounded w-1/4" /></div>)}</div>
      ) : (
        <div className="space-y-3">
          {filtered.map(d => {
            const sc = STATUS_CFG_OF(d.status);
            return (
              <div key={d.id} className="thb-card thb-card-hover p-4 md:p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-4">
                    <div className="relative p-3 rounded-lg bg-slate-50 text-thb-text-secondary">
                      <FiWifi className="w-5 h-5" />
                      <span className={`absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-white ${sc.dot}`} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-semibold text-sm text-thb-text-primary">{d.name}</h4>
                        <span className={`thb-badge ${sc.bg} ${sc.text}`}>{d.status.charAt(0).toUpperCase() + d.status.slice(1)}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-thb-text-secondary">
                        <span className="flex items-center gap-1"><FiServer className="w-3 h-3" />{d.model || '—'}</span>
                        <span className="font-mono">{d.assetTag}</span>
                        {d.location && <span className="flex items-center gap-1"><FiMapPin className="w-3 h-3" />{d.location}</span>}
                        {d.purchaseDate && <span className="flex items-center gap-1"><FiClock className="w-3 h-3" />since {formatDate(d.purchaseDate)}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => openEdit(d)} className="p-1.5 hover:bg-slate-100 rounded text-thb-text-muted hover:text-thb-primary"><FiEdit2 className="w-3.5 h-3.5" /></button>
                    <button onClick={() => handleDelete(d.id)} className="p-1.5 hover:bg-red-50 rounded text-thb-text-muted hover:text-red-500"><FiX className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="thb-card py-12 text-center">
              <FiWifi className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No network devices found</p>
              <p className="text-sm text-thb-text-muted mt-1">
                {search ? 'Try adjusting your search' : 'No network devices are registered yet — add your first device (category: network) to get started'}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
