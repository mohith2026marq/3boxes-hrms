'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  FiMonitor, FiShield, FiHeadphones, FiActivity,
  FiRefreshCw, FiAlertTriangle, FiCheckCircle,
  FiWifi, FiDatabase, FiClock, FiPlus, FiBarChart2,
} from 'react-icons/fi';
import {
  BarChart, Bar, PieChart, Pie, Cell,
  ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid,
} from 'recharts';
import toast from 'react-hot-toast';
import { getAuthHeaders } from '@/lib/token-storage';
/* Task 156-d — shared SmartHR widgets: same gradient banner / stat cards /
   panels as the Employee module dashboard (Task 155 reference). */
import { PageBreadcrumbs, DateChip, Panel, StatCard } from '@/components/dashboard/smarthr-widgets';

/* ================================================================
   IT Admin Dashboard Hub – 3Boxes HRMS
   W2B-ACCOUNTS / Fix 4 — the dashboard is now driven by REAL data:
     GET /api/assets?type=it  → { assets, pagination }  (asset registry)
     GET /api/tickets        → { tickets, pagination }  (ticket engine)
   The fabricated demo generators (fake uptime, CPU charts, security
   alerts, recent activities) were removed; panels with no real data
   source show honest empty states instead. Non-dashboard tabs route to
   the real subpages exactly as before.
   ================================================================ */

const COLORS = {
  blue: '#3B82F6',
  rose: '#F43F5E',
  amber: '#F59E0B',
  emerald: '#10B981',
  violet: '#8B5CF6',
  cyan: '#06B6D4',
  slate: '#64748B',
  orange: '#F97316',
};

const PIE_COLORS = [COLORS.emerald, COLORS.rose, COLORS.amber, COLORS.slate];

/* Task 156-d — SmartHR pastel accent rotation for stat card rows. */
const STAT_ACCENTS = [
  { bg: 'bg-[#3A57C4]/10 text-[#3A57C4]', ring: 'ring-[#3A57C4]/20' },
  { bg: 'bg-[#10B981]/10 text-[#10B981]', ring: 'ring-[#10B981]/20' },
  { bg: 'bg-[#FF9B44]/10 text-[#FF9B44]', ring: 'ring-[#FF9B44]/20' },
  { bg: 'bg-[#F43F5E]/10 text-[#F43F5E]', ring: 'ring-[#F43F5E]/20' },
  { bg: 'bg-[#009EFB]/10 text-[#009EFB]', ring: 'ring-[#009EFB]/20' },
  { bg: 'bg-[#6C4FD6]/10 text-[#6C4FD6]', ring: 'ring-[#6C4FD6]/20' },
];

/* ---------- types ---------- */

interface AssetRow {
  id: string;
  name: string;
  assetTag: string;
  category: string;
  status: string;
}

interface TicketRow {
  id: string;
  ticketId: string;
  subject: string;
  priority: string;
  status: string;
  assignedAgentName: string | null;
  category: string;
}

interface ITStat {
  label: string;
  value: string | number;
  sub: string;
  icon: React.ReactNode;
}

/* ---------- helpers ---------- */

function PieTooltip({ active, payload }: { active?: boolean; payload?: Array<{ name: string; value: number; payload: { fill: string } }> }) {
  if (!active || !payload?.length) return null;
  const item = payload[0];
  return (
    <div className="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg border border-slate-100 px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.payload.fill }} />
        <span className="text-sm font-medium text-slate-700">{item.name}</span>
      </div>
      <p className="text-lg font-bold text-slate-800 mt-1">{item.value} devices</p>
    </div>
  );
}

function BarTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg border border-slate-100 px-4 py-3">
      <p className="text-xs font-medium text-slate-500 mb-1">{label}</p>
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center gap-2 text-sm">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
          <span className="text-slate-600">{entry.name}:</span>
          <span className="font-semibold text-slate-800">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------- tab types ---------- */

type TabKey = 'dashboard' | 'devices' | 'security' | 'tickets' | 'software' | 'network';

interface TabDef {
  key: TabKey;
  label: string;
  icon: React.ReactNode;
  route?: string;
}

const TABS: TabDef[] = [
  { key: 'dashboard', label: 'Dashboard', icon: <FiActivity className="w-4 h-4" /> },
  { key: 'devices', label: 'Devices', icon: <FiMonitor className="w-4 h-4" />, route: '/it-admin/devices' },
  { key: 'security', label: 'Security', icon: <FiShield className="w-4 h-4" />, route: '/it-admin/security' },
  { key: 'tickets', label: 'Tickets', icon: <FiHeadphones className="w-4 h-4" />, route: '/it-admin/tickets' },
  { key: 'software', label: 'Software', icon: <FiDatabase className="w-4 h-4" />, route: '/it-admin/software' },
  { key: 'network', label: 'Network', icon: <FiWifi className="w-4 h-4" />, route: '/it-admin/network' },
];

/* ---------- main component ---------- */

export default function ITAdminHubPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  /* Task 156-d — date chip for the SmartHR banner right slot */
  const todayChip = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchData = useCallback(async (silent = false) => {
    setRefreshing(true);
    try {
      const [assetRes, ticketRes] = await Promise.all([
        fetch('/api/assets?type=it&limit=100', { headers: getAuthHeaders() }),
        fetch('/api/tickets?limit=100', { headers: getAuthHeaders() }),
      ]);
      const assetData = await assetRes.json().catch(() => ({}));
      const ticketData = await ticketRes.json().catch(() => ({}));
      if (!assetRes.ok && !silent) toast.error(assetData.error || 'Failed to load devices');
      if (!ticketRes.ok && !silent) toast.error(ticketData.error || 'Failed to load tickets');
      setAssets(assetData.assets || []);
      setTickets(ticketData.tickets || []);
    } catch {
      if (!silent) toast.error('Failed to refresh dashboard data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(() => { fetchData(true); }); }, [fetchData]);

  const handleTabClick = (tab: TabDef) => {
    if (tab.key === 'dashboard') {
      setActiveTab('dashboard');
    } else if (tab.route) {
      router.push(tab.route);
    }
  };

  /* ---- Quick Action handlers (real navigation) ---- */
  const handleQuickAction = (action: string) => {
    const routes: Record<string, string> = {
      'New Ticket': '/it-admin/tickets',
      'Add Device': '/it-admin/devices',
      'Run Scan': '/it-admin/security',
      'System Update': '/it-admin/software',
    };
    const route = routes[action];
    if (route) router.push(route);
  };

  const quickActions = [
    { label: 'New Ticket', icon: <FiPlus className="w-5 h-5" />, color: COLORS.blue, bgColor: 'bg-green-50' },
    { label: 'Add Device', icon: <FiMonitor className="w-5 h-5" />, color: COLORS.emerald, bgColor: 'bg-emerald-50' },
    { label: 'Run Scan', icon: <FiShield className="w-5 h-5" />, color: COLORS.rose, bgColor: 'bg-rose-50' },
    { label: 'System Update', icon: <FiRefreshCw className="w-5 h-5" />, color: COLORS.violet, bgColor: 'bg-teal-50' },
  ];

  /* ---- Real stats from the API payloads ---- */
  const stats: ITStat[] = [
    { label: 'IT Devices', value: assets.length, sub: 'in the asset registry', icon: <FiMonitor className="w-5 h-5" /> },
    { label: 'Available Devices', value: assets.filter(a => a.status === 'available').length, sub: 'ready to assign', icon: <FiCheckCircle className="w-5 h-5" /> },
    { label: 'Assigned Devices', value: assets.filter(a => a.status === 'assigned').length, sub: 'in use', icon: <FiMonitor className="w-5 h-5" /> },
    { label: 'Open Tickets', value: tickets.filter(t => t.status === 'open').length, sub: 'from the ticket engine', icon: <FiHeadphones className="w-5 h-5" /> },
    { label: 'In Progress', value: tickets.filter(t => t.status === 'in_progress').length, sub: 'tickets being worked', icon: <FiClock className="w-5 h-5" /> },
    { label: 'Critical Priority', value: tickets.filter(t => t.priority === 'critical').length, sub: 'tickets', icon: <FiAlertTriangle className="w-5 h-5" /> },
  ];

  /* Device status distribution — computed from real asset statuses */
  const deviceDist = ['available', 'assigned', 'maintenance', 'retired'].map((status, i) => ({
    name: status.charAt(0).toUpperCase() + status.slice(1),
    value: assets.filter(a => a.status === status).length,
    key: status,
    idx: i,
  })).filter(d => d.value > 0);

  /* Ticket distribution by category — computed from real tickets */
  const ticketsByCategory = Object.entries(
    tickets.reduce<Record<string, number>>((acc, t) => {
      const cat = t.category || 'general';
      acc[cat] = (acc[cat] || 0) + 1;
      return acc;
    }, {})
  ).map(([category, count]) => ({ category, count }));

  /* ---- Render helpers ---- */

  function renderStatCard(stat: ITStat, idx: number) {
    const accent = STAT_ACCENTS[idx % STAT_ACCENTS.length];
    return (
      <StatCard
        key={stat.label}
        label={stat.label}
        value={loading ? '…' : stat.value}
        sub={stat.sub}
        icon={stat.icon}
        bg={accent.bg}
        ring={accent.ring}
      />
    );
  }

  /* ================ DASHBOARD TAB ================ */

  function renderDashboardTab() {
    return (
      <div className="space-y-6">
        {/* Stats Row — real counts from the asset registry + ticket engine */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {stats.map((s, i) => renderStatCard(s, i))}
        </div>

        {/* Charts Row 1 */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Ticket Distribution — real categories from the ticket engine */}
          <Panel title="Ticket Distribution by Category" icon={<FiHeadphones className="w-4 h-4" />} accent="text-[#009EFB]">
            {ticketsByCategory.length === 0 ? (
              <div className="text-center py-12">
                <FiBarChart2 className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
                <p className="text-thb-text-secondary font-medium">No tickets yet</p>
                <p className="text-xs text-thb-text-muted mt-1">Category distribution appears once tickets exist</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={ticketsByCategory} margin={{ top: 5, right: 5, bottom: 5, left: -20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip content={<BarTooltip />} />
                  <Bar dataKey="count" fill={COLORS.blue} radius={[6, 6, 0, 0]} name="Tickets" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Panel>

          {/* Device Status — real distribution from the asset registry */}
          <Panel title="Device Status" icon={<FiMonitor className="w-4 h-4" />} accent="text-[#6C4FD6]">
            {deviceDist.length === 0 ? (
              <div className="text-center py-12">
                <FiMonitor className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
                <p className="text-thb-text-secondary font-medium">No IT devices yet</p>
                <p className="text-xs text-thb-text-muted mt-1">Register devices to see the status distribution</p>
              </div>
            ) : (
              <>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie data={deviceDist} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={4} dataKey="value" nameKey="name">
                      {deviceDist.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<PieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="grid grid-cols-2 gap-2 mt-3">
                  {deviceDist.map((d, idx) => (
                    <div key={d.name} className="flex items-center gap-2 text-xs">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} />
                      <span className="text-slate-600">{d.name}</span>
                      <span className="font-semibold text-slate-800 ml-auto">{d.value}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Panel>

          {/* System Health — no monitoring backend exists */}
          <Panel title="System Health — Last 24 Hours" icon={<FiActivity className="w-4 h-4" />} accent="text-[#3A57C4]">
            <div className="text-center py-12">
              <FiActivity className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No system metrics available</p>
              <p className="text-xs text-thb-text-muted mt-1">No monitoring backend is configured — CPU, memory and disk are not measured</p>
            </div>
          </Panel>
        </div>

        {/* Charts Row 2 */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Security Alerts — no security backend exists */}
          <Panel
            title="Security Alerts"
            icon={<FiShield className="w-4 h-4" />}
            accent="text-[#FF9B44]"
            action={
              <button
                onClick={() => router.push('/it-admin/security')}
                className="text-xs font-semibold text-[#3A57C4] hover:text-[#2C43A3] inline-flex items-center gap-1"
              >
                View All
              </button>
            }
          >
            <div className="text-center py-12">
              <FiShield className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No security alerts</p>
              <p className="text-xs text-thb-text-muted mt-1">No security monitoring backend is configured</p>
            </div>
          </Panel>

          {/* Uptime — no monitoring backend exists */}
          <Panel title="System Uptime" icon={<FiActivity className="w-4 h-4" />} accent="text-[#10B981]">
            <div className="text-center py-12">
              <FiActivity className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No uptime data</p>
              <p className="text-xs text-thb-text-muted mt-1">Uptime is not measured by any backend yet</p>
            </div>
          </Panel>

          {/* Quick Actions — real navigation */}
          <Panel title="Quick Actions" icon={<FiPlus className="w-4 h-4" />} accent="text-[#FFC107]">
            <div className="grid grid-cols-2 gap-2">
              {quickActions.map((qa) => (
                <button
                  key={qa.label}
                  onClick={() => handleQuickAction(qa.label)}
                  className={`flex flex-col items-center gap-1.5 p-3 rounded-xl ${qa.bgColor} hover:shadow-md transition-all duration-200`}
                  style={{ color: qa.color }}
                >
                  {qa.icon}
                  <span className="text-[10px] font-medium">{qa.label}</span>
                </button>
              ))}
            </div>
          </Panel>
        </div>

        {/* Recent Tickets (real) & Recent Activities (honest empty) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Recent Activities — no activity feed backend for IT */}
          <Panel title="Recent Activities" icon={<FiActivity className="w-4 h-4" />} accent="text-[#6C4FD6]">
            <div className="text-center py-12">
              <FiActivity className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No recent activities</p>
              <p className="text-xs text-thb-text-muted mt-1">No IT activity feed is recorded yet</p>
            </div>
          </Panel>

          {/* Active Tickets — real rows from the ticket engine */}
          <Panel
            title="Active Tickets"
            icon={<FiHeadphones className="w-4 h-4" />}
            accent="text-[#3A57C4]"
            action={
              <button
                onClick={() => router.push('/it-admin/tickets')}
                className="text-xs font-semibold text-[#3A57C4] hover:text-[#2C43A3] inline-flex items-center gap-1"
              >
                View All
              </button>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-100">
                    <th className="pb-2 text-left font-medium">Ticket</th>
                    <th className="pb-2 text-left font-medium">Subject</th>
                    <th className="pb-2 text-left font-medium">Priority</th>
                    <th className="pb-2 text-left font-medium">Status</th>
                    <th className="pb-2 text-left font-medium">Assignee</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={5} className="py-6 text-center text-thb-text-muted">Loading…</td></tr>
                  ) : tickets.filter(t => ['open', 'in_progress'].includes(t.status)).slice(0, 5).map((t) => (
                    <tr key={t.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                      <td className="py-2 font-medium text-slate-700">{t.ticketId}</td>
                      <td className="py-2 text-slate-600 max-w-[200px] truncate">{t.subject}</td>
                      <td className="py-2 capitalize">{t.priority}</td>
                      <td className="py-2 capitalize">{t.status.replace('_', ' ')}</td>
                      <td className="py-2 text-slate-500">{t.assignedAgentName || 'Unassigned'}</td>
                    </tr>
                  ))}
                  {tickets.filter(t => ['open', 'in_progress'].includes(t.status)).length === 0 && !loading && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center">
                        <FiHeadphones className="w-8 h-8 text-thb-text-muted mx-auto mb-2" />
                        <p className="text-thb-text-secondary font-medium">No active tickets</p>
                        <p className="text-xs text-thb-text-muted mt-1">None are open or in progress right now</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>
    );
  }

  /* ================ MAIN RENDER ================ */

  return (
    <div className="min-h-screen bg-thb-background">
      {/* Task 156-d — shared SmartHR gradient banner replaces the red/orange hero */}
      <div className="max-w-[1400px] mx-auto px-4 md:px-6 pt-6">
        <PageBreadcrumbs
          title="IT Admin Console"
          trail={['IT Admin', 'Console']}
          right={
            <>
              <DateChip value={todayChip} />
              <button
                onClick={() => fetchData()}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-white/15 border border-white/25 text-white hover:bg-white/25 transition-colors disabled:opacity-50"
              >
                <FiRefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </>
          }
        />
      </div>

      {/* Tab Navigation */}
      <div className="sticky top-0 z-20 bg-white/80 backdrop-blur-md border-b border-slate-100 px-4 md:px-6">
        <div className="max-w-[1400px] mx-auto">
          <nav className="flex gap-1 overflow-x-auto py-2 -mb-px" role="tablist">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => handleTabClick(tab)}
                className={`flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap transition-all duration-200 ${
                  activeTab === tab.key
                    ? 'bg-[#3A57C4] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-800 hover:bg-slate-50'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-[1400px] mx-auto px-4 md:px-6 py-6">
        {activeTab === 'dashboard' && renderDashboardTab()}
      </div>
    </div>
  );
}
