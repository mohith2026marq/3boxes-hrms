'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  FiMonitor, FiCpu, FiSmartphone, FiTablet, FiSearch,
  FiPlus, FiX, FiEdit2, FiTrash2, FiUser, FiCalendar, FiPackage,
} from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/authStore';
import { getAuthHeaders } from '@/lib/token-storage';

/* ================================================================
   Device Management – 3Boxes HRMS IT Admin
   W2B-ACCOUNTS / Fix 4 — now backed by the REAL asset registry.
   Contract (src/app/api/assets/route.ts):
     GET    /api/assets?type=it  → { assets, pagination }
            asset: { id, name, assetTag, category, brand, model,
                     serialNumber, purchaseDate, purchaseCost, status,
                     condition, location, warrantyExpiry, notes,
                     assignments: [{ status, employee }] }
            (type=it filters category IN laptop/desktop/phone/tablet/monitor)
     POST   /api/assets          → { asset } (name, assetTag, category required)
     PATCH  /api/assets/[id]      → field updates
     DELETE /api/assets/[id]      → removes asset + assignments
   The hardcoded demo device fallback was removed; fields the registry does
   not store (OS / RAM / storage) were dropped rather than invented.
   ================================================================ */

interface AssetEmployee {
  id: string;
  firstName: string;
  lastName: string;
  employeeId: string;
}

interface Asset {
  id: string;
  name: string;
  assetTag: string;
  category: string;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  purchaseDate: string | null;
  purchaseCost: number | null;
  status: string;
  condition: string;
  location: string | null;
  warrantyExpiry: string | null;
  notes: string | null;
  assignments: Array<{ status: string; employee: AssetEmployee }>;
}

type DeviceType = 'laptop' | 'desktop' | 'phone' | 'tablet' | 'monitor';

const TYPE_ICON: Record<string, React.ReactNode> = {
  laptop: <FiCpu className="w-5 h-5" />,
  desktop: <FiMonitor className="w-5 h-5" />,
  phone: <FiSmartphone className="w-5 h-5" />,
  tablet: <FiTablet className="w-5 h-5" />,
  monitor: <FiMonitor className="w-5 h-5" />,
};

/* Asset statuses (registry vocabulary) mapped to display states */
function displayStatus(status: string): string {
  if (status === 'maintenance') return 'repair';
  return status; // available | assigned | retired | ...
}

function STATUS_CFG_OF(status: string): { bg: string; text: string } {
  const s = displayStatus(status);
  const map: Record<string, { bg: string; text: string }> = {
    available: { bg: 'bg-emerald-100', text: 'text-emerald-700' },
    assigned: { bg: 'bg-green-100', text: 'text-green-700' },
    repair: { bg: 'bg-amber-100', text: 'text-amber-700' },
    retired: { bg: 'bg-slate-100', text: 'text-slate-600' },
  };
  return map[s] || { bg: 'bg-slate-100', text: 'text-slate-600' };
}

function formatDate(d: string | null): string {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function assignedTo(asset: Asset): string {
  const active = asset.assignments?.find(a => a.status === 'assigned');
  if (!active) return '';
  return `${active.employee.firstName} ${active.employee.lastName}`.trim();
}

const EMPTY_FORM = {
  name: '',
  assetTag: '',
  category: 'laptop' as DeviceType,
  serialNumber: '',
  brand: '',
  model: '',
  purchaseDate: '',
  warrantyExpiry: '',
};

export default function DeviceManagementPage() {
  useAuthStore();
  const [devices, setDevices] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<DeviceType | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Asset | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const fetchDevices = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/assets?type=it&limit=100', { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load devices');
      setDevices(data.assets || []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load devices';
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
    const matchSearch =
      d.name.toLowerCase().includes(q) ||
      (d.assetTag || '').toLowerCase().includes(q) ||
      (d.serialNumber || '').toLowerCase().includes(q) ||
      assignedTo(d).toLowerCase().includes(q);
    const matchType = filterType === 'all' || d.category === filterType;
    const matchStatus = filterStatus === 'all' || displayStatus(d.status) === filterStatus;
    return matchSearch && matchType && matchStatus;
  });

  function openAdd() { setEditing(null); setForm(EMPTY_FORM); setShowForm(true); }
  function openEdit(d: Asset) {
    setEditing(d);
    setForm({
      name: d.name,
      assetTag: d.assetTag,
      category: (d.category as DeviceType) || 'laptop',
      serialNumber: d.serialNumber || '',
      brand: d.brand || '',
      model: d.model || '',
      purchaseDate: d.purchaseDate ? d.purchaseDate.split('T')[0] : '',
      warrantyExpiry: d.warrantyExpiry ? d.warrantyExpiry.split('T')[0] : '',
    });
    setShowForm(true);
  }
  function closeForm() { setShowForm(false); setEditing(null); }

  async function handleSave() {
    if (!form.name || !form.assetTag) { toast.error('Device name and asset tag are required'); return; }
    try {
      setSaving(true);
      const payload: Record<string, unknown> = {
        name: form.name,
        category: form.category,
        brand: form.brand || null,
        model: form.model || null,
        serialNumber: form.serialNumber || null,
        purchaseDate: form.purchaseDate || null,
        warrantyExpiry: form.warrantyExpiry || null,
      };
      let res: Response;
      if (editing) {
        res = await fetch(`/api/assets/${editing.id}`, {
          method: 'PATCH',
          headers: getAuthHeaders(),
          body: JSON.stringify(payload),
        });
      } else {
        res = await fetch('/api/assets', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ ...payload, assetTag: form.assetTag, condition: 'new' }),
        });
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save device');
      toast.success(editing ? 'Device updated in the asset registry' : 'Device added to the asset registry');
      closeForm();
      fetchDevices();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to save device');
    } finally { setSaving(false); }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/assets/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete device');
      toast.success('Device removed from the asset registry');
      fetchDevices();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete device');
    }
  }

  const statCounts = {
    total: devices.length,
    available: devices.filter(d => d.status === 'available').length,
    assigned: devices.filter(d => d.status === 'assigned').length,
    repair: devices.filter(d => d.status === 'maintenance').length,
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-thb-text-primary">Device Management</h1>
          <p className="text-sm text-thb-text-secondary mt-1">Track and manage IT devices across the organization</p>
        </div>
        <button onClick={openAdd} className="inline-flex items-center gap-2 px-4 py-2 bg-thb-primary text-white rounded-lg text-sm font-medium hover:opacity-90 transition">
          <FiPlus className="w-4 h-4" /> Add Device
        </button>
      </div>

      {/* Stat Cards — real counts from the asset registry */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Devices', value: statCounts.total, icon: <FiMonitor />, color: 'text-thb-primary', bg: 'bg-green-50' },
          { label: 'Available', value: statCounts.available, icon: <FiMonitor />, color: 'text-emerald-600', bg: 'bg-emerald-50' },
          { label: 'Assigned', value: statCounts.assigned, icon: <FiUser />, color: 'text-green-600', bg: 'bg-green-50' },
          { label: 'In Repair', value: statCounts.repair, icon: <FiMonitor />, color: 'text-amber-600', bg: 'bg-amber-50' },
        ].map(s => (
          <div key={s.label} className="thb-card p-4">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-lg ${s.bg} ${s.color}`}>{s.icon}</div>
              <div>
                <p className="text-2xl font-bold text-thb-text-primary">{s.value}</p>
                <p className="text-xs text-thb-text-muted">{s.label}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Search & Filter */}
      <div className="thb-card p-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-thb-text-muted w-4 h-4" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search devices, asset tags, serial numbers, assignees..." className="w-full pl-9 pr-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
          </div>
          <select value={filterType} onChange={e => setFilterType(e.target.value as DeviceType | 'all')} className="px-3 py-2 border border-thb-border rounded-lg text-sm text-thb-text-secondary focus:outline-none">
            <option value="all">All Types</option>
            <option value="laptop">Laptop</option>
            <option value="desktop">Desktop</option>
            <option value="phone">Phone</option>
            <option value="tablet">Tablet</option>
            <option value="monitor">Monitor</option>
          </select>
          <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} className="px-3 py-2 border border-thb-border rounded-lg text-sm text-thb-text-secondary focus:outline-none">
            <option value="all">All Status</option>
            <option value="available">Available</option>
            <option value="assigned">Assigned</option>
            <option value="repair">Repair</option>
            <option value="retired">Retired</option>
          </select>
        </div>
      </div>

      {/* Load error */}
      {loadError && !loading && (
        <div className="thb-card p-6 text-center">
          <FiPackage className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-thb-text-secondary font-medium">Couldn&apos;t load devices</p>
          <p className="text-sm text-thb-text-muted mt-1">{loadError}</p>
          <button onClick={() => fetchDevices()} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-thb-primary text-white hover:opacity-90">
            Try again
          </button>
        </div>
      )}

      {/* Inline Add/Edit Form */}
      {showForm && (
        <div className="thb-card p-4 md:p-6 border-l-4 border-l-thb-primary animate-fade-in">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-thb-text-primary">{editing ? 'Edit Device' : 'Add New Device'}</h3>
            <button onClick={closeForm} className="p-1 hover:bg-slate-100 rounded"><FiX className="w-4 h-4 text-thb-text-muted" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Device Name <span className="text-red-500 font-bold">*</span></label>
              <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="e.g., ThinkPad X1 Carbon" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Asset Tag <span className="text-red-500 font-bold">*</span></label>
              <input value={form.assetTag} onChange={e => setForm(p => ({ ...p, assetTag: e.target.value }))} placeholder="e.g., AST-0142" disabled={!!editing} title={editing ? 'Asset tag is the registry key and cannot be changed' : undefined} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20 disabled:bg-slate-50 disabled:text-thb-text-muted" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Type</label>
              <select value={form.category} onChange={e => setForm(p => ({ ...p, category: e.target.value as DeviceType }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none">
                <option value="laptop">Laptop</option><option value="desktop">Desktop</option><option value="phone">Phone</option><option value="tablet">Tablet</option><option value="monitor">Monitor</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Serial Number</label>
              <input value={form.serialNumber} onChange={e => setForm(p => ({ ...p, serialNumber: e.target.value }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Brand</label>
              <input value={form.brand} onChange={e => setForm(p => ({ ...p, brand: e.target.value }))} placeholder="e.g., Lenovo" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Model</label>
              <input value={form.model} onChange={e => setForm(p => ({ ...p, model: e.target.value }))} placeholder="e.g., X1 Carbon Gen 12" className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Purchase Date</label>
              <input type="date" value={form.purchaseDate} onChange={e => setForm(p => ({ ...p, purchaseDate: e.target.value }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-thb-text-secondary mb-1 block">Warranty End</label>
              <input type="date" value={form.warrantyExpiry} onChange={e => setForm(p => ({ ...p, warrantyExpiry: e.target.value }))} className="w-full px-3 py-2 border border-thb-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-thb-primary/20" />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={handleSave} disabled={saving} className="px-4 py-2 bg-thb-primary text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50">{saving ? 'Saving...' : editing ? 'Update' : 'Add'} Device</button>
            <button onClick={closeForm} className="px-4 py-2 border border-thb-border rounded-lg text-sm text-thb-text-secondary hover:bg-slate-50">Cancel</button>
          </div>
        </div>
      )}

      {/* Device Card Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="thb-card p-5 animate-pulse"><div className="h-4 bg-slate-200 rounded w-3/4 mb-3" /><div className="h-3 bg-slate-200 rounded w-1/2 mb-2" /><div className="h-3 bg-slate-200 rounded w-2/3" /></div>)}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map(d => {
            const sc = STATUS_CFG_OF(d.status);
            const assignee = assignedTo(d);
            return (
              <div key={d.id} className="thb-card thb-card-hover p-5">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-lg bg-slate-50 text-thb-text-secondary">{TYPE_ICON[d.category] || <FiMonitor className="w-5 h-5" />}</div>
                    <div>
                      <h4 className="font-semibold text-sm text-thb-text-primary">{d.name}</h4>
                      <p className="text-xs text-thb-text-muted">{d.assetTag} &middot; {d.category.charAt(0).toUpperCase() + d.category.slice(1)}</p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => openEdit(d)} className="p-1.5 hover:bg-slate-100 rounded text-thb-text-muted hover:text-thb-primary"><FiEdit2 className="w-3.5 h-3.5" /></button>
                    <button onClick={() => handleDelete(d.id)} className="p-1.5 hover:bg-red-50 rounded text-thb-text-muted hover:text-red-500"><FiTrash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between"><span className="text-thb-text-muted">S/N</span><span className="text-thb-text-secondary font-mono">{d.serialNumber || '—'}</span></div>
                  {assignee && <div className="flex justify-between"><span className="text-thb-text-muted">Assigned</span><span className="text-thb-text-secondary">{assignee}</span></div>}
                  <div className="flex justify-between"><span className="text-thb-text-muted">Brand / Model</span><span className="text-thb-text-secondary truncate max-w-[140px]">{[d.brand, d.model].filter(Boolean).join(' ') || '—'}</span></div>
                  {d.warrantyExpiry && <div className="flex justify-between items-center"><span className="text-thb-text-muted">Warranty</span><div className="flex items-center gap-1"><FiCalendar className="w-3 h-3 text-thb-text-muted" /><span className="text-thb-text-secondary">{formatDate(d.warrantyExpiry)}</span></div></div>}
                </div>
                <div className="mt-3 pt-3 border-t border-thb-border">
                  <span className={`thb-badge ${sc.bg} ${sc.text}`}>{displayStatus(d.status).charAt(0).toUpperCase() + displayStatus(d.status).slice(1)}</span>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full thb-card py-12 text-center">
              <FiMonitor className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No devices found</p>
              <p className="text-sm text-thb-text-muted mt-1">
                {search || filterType !== 'all' || filterStatus !== 'all' ? 'Try adjusting your filters' : 'No IT devices are registered in the asset registry yet — add your first device to get started'}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
