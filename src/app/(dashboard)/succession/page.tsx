'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  FiTarget,
  FiTrendingUp,
  FiUsers,
  FiAlertTriangle,
  FiPlus,
  FiX,
  FiSearch,
  FiEdit2,
  FiTrash2,
} from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/authStore';
import { getAuthHeaders } from '@/lib/token-storage';
import ModuleTips from '@/components/ModuleTips';
import ModuleWorkflow from '@/components/ModuleWorkflow';

/* W2B-ACCOUNTS / Fix 3 — this page is now wired to the REAL succession API.
   Contracts (src/app/api/succession/route.ts + [id]/route.ts):
     GET    /api/succession                → { plans, total, stats }
            plan: { id, positionTitle, departmentId, currentHolderId,
                    riskLevel (critical|high|medium|low), readinessStatus,
                    notes, targetDate, createdAt, department, currentHolder,
                    candidates: [{ id, employeeId, readinessLevel,
                                   developmentNeeds, notes, employee }] }
     POST   /api/succession                → create plan { positionTitle, ... }
     POST   /api/succession { action: 'add_candidate', successionPlanId,
                              employeeId, readinessLevel, ... }
     PUT    /api/succession/[id]           → update plan / update_candidate /
                                             remove_candidate
     DELETE /api/succession/[id]            → delete plan
   The demo candidate/position arrays were removed. The 9-box grid needs
   performance + potential ratings which the backend does not store, so that
   tab says so honestly instead of showing fabricated placements. */

/* ── Types (API shapes) ── */
interface EmployeeRef {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  department?: { name: string } | null;
  designation?: { title: string } | null;
}

interface Candidate {
  id: string;
  successionPlanId: string;
  employeeId: string;
  readinessLevel: string;
  developmentNeeds: string | null;
  notes: string | null;
  employee: EmployeeRef | null;
}

interface Plan {
  id: string;
  positionTitle: string;
  departmentId: string | null;
  currentHolderId: string | null;
  riskLevel: string;
  readinessStatus: string;
  notes: string | null;
  targetDate: string | null;
  createdAt: string;
  candidates: Candidate[];
  department: { id: string; name: string } | null;
  currentHolder: EmployeeRef | null;
}

interface Stats {
  criticalRoles: number;
  successorsIdentified: number;
  readyNow: number;
  developmentNeeded: number;
}

/* ── Helpers ── */
function fullName(e: EmployeeRef | null | undefined): string {
  if (!e) return 'Unknown';
  return [e.firstName, e.lastName].filter(Boolean).join(' ') || 'Unknown';
}

function formatDate(d: string | null | undefined) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function getRiskBadge(risk: string) {
  const map: Record<string, string> = {
    critical: 'thb-badge thb-badge-error',
    high: 'bg-orange-100 text-orange-700 thb-badge',
    medium: 'thb-badge thb-badge-warning',
    low: 'thb-badge thb-badge-success',
  };
  const labels: Record<string, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
  return { className: map[risk] || 'thb-badge thb-badge-info', label: labels[risk] || risk };
}

const READINESS_LEVELS = [
  { value: 'ready_now', label: 'Ready Now' },
  { value: 'ready_1_2_years', label: '1-2 Years' },
  { value: 'ready_3_5_years', label: '3-5 Years' },
  { value: 'developing', label: 'Developing' },
  { value: 'development_needed', label: 'Development Needed' },
];

function getReadinessBadge(readiness: string) {
  const map: Record<string, string> = {
    ready_now: 'thb-badge thb-badge-success',
    ready_1_2_years: 'thb-badge thb-badge-warning',
    ready_3_5_years: 'bg-slate-100 text-slate-600 thb-badge',
    developing: 'bg-amber-100 text-amber-700 thb-badge',
    development_needed: 'thb-badge thb-badge-error',
    identified: 'thb-badge thb-badge-info',
  };
  const labels: Record<string, string> = {
    ready_now: 'Ready Now',
    ready_1_2_years: '1-2 Years',
    ready_3_5_years: '3-5 Years',
    developing: 'Developing',
    development_needed: 'Dev Needed',
    identified: 'Identified',
  };
  return { className: map[readiness] || 'thb-badge thb-badge-info', label: labels[readiness] || readiness };
}

const RISK_LEVELS = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

const READINESS_STATUSES = [
  { value: 'identified', label: 'Identified' },
  { value: 'developing', label: 'Developing' },
  { value: 'ready_now', label: 'Ready Now' },
];

/* ── Tips & Workflow ── */
const successionTips = [
  { title: 'Identify Key Roles', description: 'Start by identifying positions that are critical to business continuity and have limited talent availability.' },
  { title: 'Assess Readiness', description: 'Evaluate successor candidates on performance, potential, and readiness to step into key roles.' },
  { title: 'Development Plans', description: 'Create individualized development plans to close skills gaps and prepare successors for future roles.' },
  { title: 'Talent Pipeline', description: 'Build a deep talent pipeline with multiple candidates per critical role to reduce single-point-of-failure risk.' },
  { title: 'Review Cycles', description: 'Conduct regular succession planning reviews to keep the pipeline current and aligned with organizational changes.' },
];

const successionWorkflowSteps = [
  { step: 1, title: 'Identify Critical Roles', description: 'Determine which positions are essential for business continuity and strategic success' },
  { step: 2, title: 'Assess Current Talent', description: 'Evaluate the performance and potential of existing employees using the 9-box grid' },
  { step: 3, title: 'Identify Successors', description: 'Select and nominate potential successors for each critical position' },
  { step: 4, title: 'Create Development Plans', description: 'Design targeted development programs to close skills gaps for each successor' },
  { step: 5, title: 'Provide Mentoring', description: 'Pair successors with senior leaders for mentoring and experiential learning' },
  { step: 6, title: 'Track Progress', description: 'Monitor development milestones and readiness progression over time' },
  { step: 7, title: 'Validate Readiness', description: 'Assess and confirm when successors are ready to assume their target roles' },
  { step: 8, title: 'Update Plan', description: 'Refresh the succession plan with new insights, roles, and candidate updates' },
];

/* ── Component ── */
export default function SuccessionPage() {
  const { user } = useAuthStore();
  const isAdmin = ['super_admin', 'tenant_admin', 'ceo', 'admin'].includes(user?.role || '');

  const [plans, setPlans] = useState<Plan[]>([]);
  const [stats, setStats] = useState<Stats>({ criticalRoles: 0, successorsIdentified: 0, readyNow: 0, developmentNeeded: 0 });
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'grid' | 'pipeline' | 'risk'>('pipeline');

  /* Plan form */
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState({
    positionTitle: '',
    departmentId: '',
    currentHolderId: '',
    riskLevel: 'medium',
    readinessStatus: 'identified',
    notes: '',
    targetDate: '',
  });
  const [submittingPlan, setSubmittingPlan] = useState(false);

  /* Candidate form */
  const [showCandidateForm, setShowCandidateForm] = useState(false);
  const [candidateForm, setCandidateForm] = useState({
    successionPlanId: '',
    employeeId: '',
    readinessLevel: 'developing',
    developmentNeeds: '',
    notes: '',
  });
  const [submittingCandidate, setSubmittingCandidate] = useState(false);

  /* Candidate edit (readiness / development needs) */
  const [editingCandidate, setEditingCandidate] = useState<{ plan: Plan; candidate: Candidate } | null>(null);
  const [candidateEditForm, setCandidateEditForm] = useState({ readinessLevel: 'developing', developmentNeeds: '' });
  const [savingCandidate, setSavingCandidate] = useState(false);

  const [deletePlanId, setDeletePlanId] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<{ plan: Plan; candidate: Candidate } | null>(null);
  const [deleting, setDeleting] = useState(false);

  /* Fetch real plans + stats */
  const fetchData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/succession', { headers: getAuthHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load succession plans');
      setPlans(data.plans || []);
      setStats(data.stats || { criticalRoles: 0, successorsIdentified: 0, readyNow: 0, developmentNeeded: 0 });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load succession plans';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(() => { fetchData(); }); }, [fetchData]);

  /* Real pickers for the forms */
  useEffect(() => {
    queueMicrotask(async () => {
      try {
        const empRes = await fetch('/api/employees?limit=500', { headers: getAuthHeaders() });
        if (empRes.ok) {
          const data = await empRes.json();
          setEmployees(data.employees || []);
        }
      } catch { /* picker stays empty */ }
      try {
        const deptRes = await fetch('/api/departments?limit=100', { headers: getAuthHeaders() });
        if (deptRes.ok) {
          const data = await deptRes.json();
          setDepartments(data.departments || []);
        }
      } catch { /* picker stays empty */ }
    });
  }, []);

  /* Stats — all derived from the real API payload */
  const keyPositions = plans.length;
  const identifiedSuccessors = stats.successorsIdentified;
  const readyNow = stats.readyNow;
  const criticalGaps = plans.filter(p => p.riskLevel === 'critical' && p.candidates.length < 2).length;

  /* Filtered */
  const filteredPlans = plans.filter(p => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      p.positionTitle.toLowerCase().includes(q) ||
      (p.department?.name || '').toLowerCase().includes(q) ||
      fullName(p.currentHolder).toLowerCase().includes(q)
    );
  });
  const filteredCandidates = plans.flatMap(p => p.candidates).filter(c => {
    if (!search) return true;
    const q = search.toLowerCase();
    return fullName(c.employee).toLowerCase().includes(q) ||
      (c.employee?.designation?.title || '').toLowerCase().includes(q) ||
      (c.employee?.department?.name || '').toLowerCase().includes(q);
  });

  /* Plan form handlers */
  const openAddPlanForm = () => {
    setEditingPlanId(null);
    setPlanForm({ positionTitle: '', departmentId: '', currentHolderId: '', riskLevel: 'medium', readinessStatus: 'identified', notes: '', targetDate: '' });
    setShowPlanForm(true); setShowCandidateForm(false);
    setTimeout(() => document.getElementById('crud-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  };

  const openEditPlanForm = (p: Plan) => {
    setEditingPlanId(p.id);
    setPlanForm({
      positionTitle: p.positionTitle,
      departmentId: p.departmentId || '',
      currentHolderId: p.currentHolderId || '',
      riskLevel: p.riskLevel,
      readinessStatus: p.readinessStatus,
      notes: p.notes || '',
      targetDate: p.targetDate ? p.targetDate.split('T')[0] : '',
    });
    setShowPlanForm(true); setShowCandidateForm(false);
    setTimeout(() => document.getElementById('crud-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  };

  const handleCancelPlanForm = () => { setShowPlanForm(false); setEditingPlanId(null); };

  const handleSavePlan = async () => {
    if (!planForm.positionTitle) { toast.error('Position title is required'); return; }
    try {
      setSubmittingPlan(true);
      const payload = {
        positionTitle: planForm.positionTitle,
        departmentId: planForm.departmentId || null,
        currentHolderId: planForm.currentHolderId || null,
        riskLevel: planForm.riskLevel,
        readinessStatus: planForm.readinessStatus,
        notes: planForm.notes || null,
        targetDate: planForm.targetDate || null,
      };
      const res = await fetch(editingPlanId ? `/api/succession/${editingPlanId}` : '/api/succession', {
        method: editingPlanId ? 'PUT' : 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save plan');
      toast.success(editingPlanId ? 'Plan updated' : 'Plan created');
      handleCancelPlanForm();
      fetchData();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to save plan');
    } finally { setSubmittingPlan(false); }
  };

  const handleDeletePlan = async (id: string) => {
    try {
      setDeleting(true);
      const res = await fetch(`/api/succession/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete plan');
      toast.success('Plan deleted');
      setDeletePlanId(null);
      fetchData();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete plan');
    } finally { setDeleting(false); }
  };

  /* Candidate form handlers */
  const openAddCandidateForm = (planId?: string) => {
    setCandidateForm({ successionPlanId: planId || '', employeeId: '', readinessLevel: 'developing', developmentNeeds: '', notes: '' });
    setShowCandidateForm(true); setShowPlanForm(false);
    setTimeout(() => document.getElementById('crud-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  };

  const handleCancelCandidateForm = () => { setShowCandidateForm(false); };

  const handleSaveCandidate = async () => {
    if (!candidateForm.successionPlanId || !candidateForm.employeeId) { toast.error('Select a position and an employee'); return; }
    try {
      setSubmittingCandidate(true);
      const res = await fetch('/api/succession', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: 'add_candidate', ...candidateForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add candidate');
      toast.success('Candidate added');
      handleCancelCandidateForm();
      fetchData();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to add candidate');
    } finally { setSubmittingCandidate(false); }
  };

  /* Candidate edit */
  const openEditCandidate = (plan: Plan, candidate: Candidate) => {
    setEditingCandidate({ plan, candidate });
    setCandidateEditForm({ readinessLevel: candidate.readinessLevel, developmentNeeds: candidate.developmentNeeds || '' });
    setTimeout(() => document.getElementById('candidate-edit')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
  };

  const handleSaveCandidateEdit = async () => {
    if (!editingCandidate) return;
    const { plan, candidate } = editingCandidate;
    try {
      setSavingCandidate(true);
      const res = await fetch(`/api/succession/${plan.id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          action: 'update_candidate',
          candidateId: candidate.id,
          readinessLevel: candidateEditForm.readinessLevel,
          developmentNeeds: candidateEditForm.developmentNeeds || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update candidate');
      toast.success('Candidate updated');
      setEditingCandidate(null);
      fetchData();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to update candidate');
    } finally { setSavingCandidate(false); }
  };

  const handleRemoveCandidate = async () => {
    if (!deleteCandidate) return;
    const { plan, candidate } = deleteCandidate;
    try {
      setDeleting(true);
      const res = await fetch(`/api/succession/${plan.id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: 'remove_candidate', candidateId: candidate.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to remove candidate');
      toast.success('Candidate removed');
      setDeleteCandidate(null);
      fetchData();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to remove candidate');
    } finally { setDeleting(false); }
  };

  const tabs = [
    { key: 'pipeline' as const, label: 'Talent Pipeline', icon: FiUsers },
    { key: 'risk' as const, label: 'Risk Assessment', icon: FiAlertTriangle },
    { key: 'grid' as const, label: '9-Box Grid', icon: FiTarget },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-thb-text-primary flex items-center gap-2">
            <FiTarget className="w-6 h-6 text-teal-500" />
            Succession Planning
          </h1>
          <p className="text-thb-text-secondary mt-1">Manage talent pipeline and succession readiness</p>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2">
            <button onClick={() => openAddCandidateForm()} className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-500 text-white rounded-lg hover:bg-teal-600 font-medium text-sm shadow-sm shadow-teal-500/25 transition-colors">
              <FiPlus className="w-4 h-4" />Add Successor
            </button>
            <button onClick={openAddPlanForm} className="inline-flex items-center gap-2 px-4 py-2.5 border border-teal-500 text-teal-600 rounded-lg hover:bg-teal-50 font-medium text-sm transition-colors">
              <FiPlus className="w-4 h-4" />Add Key Position
            </button>
          </div>
        )}
      </div>

      {/* Module Tips & Workflow */}
      <ModuleTips moduleKey="succession" title="Succession Planning Tips" tips={successionTips} userRole={user?.role} />
      <ModuleWorkflow moduleKey="succession" title="How to Build a Succession Plan" subtitle="Follow this workflow to build a robust talent pipeline" steps={successionWorkflowSteps} accentColor="blue" userRole={user?.role} />

      {/* Stats Cards — real API stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-teal-50"><FiTarget className="w-4 h-4 text-teal-600" /></div>
            <div>
              <p className="text-xs font-medium text-thb-text-secondary">Key Positions</p>
              <p className="text-xl font-bold text-thb-text-primary">{keyPositions}</p>
            </div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-50"><FiUsers className="w-4 h-4 text-green-600" /></div>
            <div>
              <p className="text-xs font-medium text-thb-text-secondary">Identified Successors</p>
              <p className="text-xl font-bold text-thb-text-primary">{identifiedSuccessors}</p>
            </div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-50"><FiTrendingUp className="w-4 h-4 text-emerald-600" /></div>
            <div>
              <p className="text-xs font-medium text-thb-text-secondary">Ready Now</p>
              <p className="text-xl font-bold text-emerald-600">{readyNow}</p>
            </div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-red-50"><FiAlertTriangle className="w-4 h-4 text-red-600" /></div>
            <div>
              <p className="text-xs font-medium text-thb-text-secondary">Critical Gaps</p>
              <p className="text-xl font-bold text-red-600">{criticalGaps}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-thb-border overflow-x-auto">
        {tabs.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)} className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${activeTab === tab.key ? 'border-teal-500 text-teal-600' : 'border-transparent text-thb-text-secondary hover:text-thb-text-primary'}`}>
            <tab.icon className="w-4 h-4" />{tab.label}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-thb-text-muted" />
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search successors, positions..." className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400" />
        </div>
      </div>

      {/* Load error */}
      {loadError && !loading && (
        <div className="thb-card p-6 text-center">
          <FiAlertTriangle className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-thb-text-secondary font-medium">Couldn&apos;t load succession plans</p>
          <p className="text-sm text-thb-text-muted mt-1">{loadError}</p>
          <button onClick={() => fetchData()} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-teal-500 text-white hover:bg-teal-600">
            Try again
          </button>
        </div>
      )}

      {/* Plan Form (Add / Edit Key Position) */}
      {showPlanForm && (
        <div id="crud-form" className="thb-card border-l-4 border-l-teal-500 animate-slide-in-down">
          <div className="p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-semibold text-thb-text-primary">{editingPlanId ? 'Edit Key Position' : 'Add Key Position'}</h2>
              <button onClick={handleCancelPlanForm} className="p-2 rounded-lg text-thb-text-muted hover:text-thb-text-primary hover:bg-slate-100 transition-colors"><FiX className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Position Title <span className="text-red-500 font-bold">*</span></label>
                <input type="text" value={planForm.positionTitle} onChange={e => setPlanForm(p => ({ ...p, positionTitle: e.target.value }))} placeholder="e.g., VP of Engineering" className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400" />
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Department</label>
                <select value={planForm.departmentId} onChange={e => setPlanForm(p => ({ ...p, departmentId: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400 bg-white">
                  <option value="">No department</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Current Holder</label>
                <select value={planForm.currentHolderId} onChange={e => setPlanForm(p => ({ ...p, currentHolderId: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400 bg-white">
                  <option value="">Not specified</option>
                  {employees.map(e => <option key={e.id} value={e.id}>{fullName(e)}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Risk Level</label>
                <select value={planForm.riskLevel} onChange={e => setPlanForm(p => ({ ...p, riskLevel: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400 bg-white">
                  {RISK_LEVELS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Readiness Status</label>
                <select value={planForm.readinessStatus} onChange={e => setPlanForm(p => ({ ...p, readinessStatus: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400 bg-white">
                  {READINESS_STATUSES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Target Date</label>
                <input type="date" value={planForm.targetDate} onChange={e => setPlanForm(p => ({ ...p, targetDate: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400" />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Notes</label>
                <input type="text" value={planForm.notes} onChange={e => setPlanForm(p => ({ ...p, notes: e.target.value }))} placeholder="Impact if vacant, context..." className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400" />
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-thb-border">
              <button onClick={handleCancelPlanForm} className="px-4 py-2.5 rounded-lg border border-thb-border text-sm font-medium text-thb-text-secondary hover:bg-slate-50 transition-colors">Cancel</button>
              <button onClick={handleSavePlan} disabled={submittingPlan} className="px-6 py-2.5 rounded-lg bg-teal-500 text-white text-sm font-medium hover:bg-teal-600 disabled:opacity-50 shadow-sm shadow-teal-500/25 transition-colors">{submittingPlan ? 'Saving...' : editingPlanId ? 'Update' : 'Create'} Position</button>
            </div>
          </div>
        </div>
      )}

      {/* Candidate Form (Add Successor) */}
      {showCandidateForm && (
        <div id="crud-form" className="thb-card border-l-4 border-l-teal-500 animate-slide-in-down">
          <div className="p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-semibold text-thb-text-primary">Add Successor Candidate</h2>
              <button onClick={handleCancelCandidateForm} className="p-2 rounded-lg text-thb-text-muted hover:text-thb-text-primary hover:bg-slate-100 transition-colors"><FiX className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Key Position <span className="text-red-500 font-bold">*</span></label>
                <select value={candidateForm.successionPlanId} onChange={e => setCandidateForm(p => ({ ...p, successionPlanId: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400 bg-white">
                  <option value="">Select position...</option>
                  {plans.map(p => <option key={p.id} value={p.id}>{p.positionTitle}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Employee <span className="text-red-500 font-bold">*</span></label>
                <select value={candidateForm.employeeId} onChange={e => setCandidateForm(p => ({ ...p, employeeId: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400 bg-white">
                  <option value="">Select employee...</option>
                  {employees.map(e => <option key={e.id} value={e.id}>{fullName(e)}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Readiness</label>
                <select value={candidateForm.readinessLevel} onChange={e => setCandidateForm(p => ({ ...p, readinessLevel: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400 bg-white">
                  {READINESS_LEVELS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Development Needs</label>
                <input type="text" value={candidateForm.developmentNeeds} onChange={e => setCandidateForm(p => ({ ...p, developmentNeeds: e.target.value }))} placeholder="e.g., Executive coaching" className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400" />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-thb-text-secondary mb-1">Notes</label>
                <input type="text" value={candidateForm.notes} onChange={e => setCandidateForm(p => ({ ...p, notes: e.target.value }))} placeholder="Context for this candidate" className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400" />
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-thb-border">
              <button onClick={handleCancelCandidateForm} className="px-4 py-2.5 rounded-lg border border-thb-border text-sm font-medium text-thb-text-secondary hover:bg-slate-50 transition-colors">Cancel</button>
              <button onClick={handleSaveCandidate} disabled={submittingCandidate} className="px-6 py-2.5 rounded-lg bg-teal-500 text-white text-sm font-medium hover:bg-teal-600 disabled:opacity-50 shadow-sm shadow-teal-500/25 transition-colors">{submittingCandidate ? 'Saving...' : 'Add Candidate'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Candidate edit inline */}
      {editingCandidate && (
        <div id="candidate-edit" className="thb-card p-4 border-l-4 border-l-teal-500">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-thb-text-primary">Edit candidate — {fullName(editingCandidate.candidate.employee)}</h3>
            <button onClick={() => setEditingCandidate(null)} className="p-1.5 rounded-lg text-thb-text-muted hover:text-thb-text-primary hover:bg-slate-100"><FiX className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-thb-text-secondary mb-1">Readiness</label>
              <select value={candidateEditForm.readinessLevel} onChange={e => setCandidateEditForm(p => ({ ...p, readinessLevel: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400 bg-white">
                {READINESS_LEVELS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-thb-text-secondary mb-1">Development Needs</label>
              <input type="text" value={candidateEditForm.developmentNeeds} onChange={e => setCandidateEditForm(p => ({ ...p, developmentNeeds: e.target.value }))} placeholder="e.g., Financial acumen training" className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-400" />
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 mt-4">
            <button onClick={() => setEditingCandidate(null)} className="px-4 py-2 rounded-lg border border-thb-border text-sm font-medium text-thb-text-secondary hover:bg-slate-50 transition-colors">Cancel</button>
            <button onClick={handleSaveCandidateEdit} disabled={savingCandidate} className="px-6 py-2 rounded-lg bg-teal-500 text-white text-sm font-medium hover:bg-teal-600 disabled:opacity-50 transition-colors">{savingCandidate ? 'Saving...' : 'Save'}</button>
          </div>
        </div>
      )}

      {/* Talent Pipeline */}
      {activeTab === 'pipeline' && (
        <div className="space-y-4">
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => <div key={i} className="thb-card p-4 animate-pulse"><div className="h-4 bg-slate-200 rounded w-1/3 mb-3" /><div className="h-3 bg-slate-200 rounded w-2/3" /></div>)}
            </div>
          ) : filteredPlans.length === 0 ? (
            <div className="thb-card p-6 text-center">
              <FiTarget className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No succession plans yet</p>
              <p className="text-sm text-thb-text-muted mt-1">
                {isAdmin ? 'Add a key position to start building the pipeline' : 'No succession plans have been created yet'}
              </p>
              {isAdmin && (
                <button onClick={openAddPlanForm} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-teal-500 text-white hover:bg-teal-600">
                  <FiPlus className="w-4 h-4" />Add Key Position
                </button>
              )}
            </div>
          ) : filteredPlans.map(pos => {
            const riskBadge = getRiskBadge(pos.riskLevel);
            return (
              <div key={pos.id} className="thb-card p-4">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="text-sm font-semibold text-thb-text-primary">{pos.positionTitle}</p>
                    <p className="text-xs text-thb-text-muted">
                      {pos.department?.name || 'No department'} &middot; Incumbent: {pos.currentHolder ? fullName(pos.currentHolder) : 'Not specified'}
                      {pos.targetDate && <> &middot; Target {formatDate(pos.targetDate)}</>}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={riskBadge.className}>{riskBadge.label}</span>
                    {isAdmin && (
                      <div className="flex items-center gap-1">
                        <button onClick={() => openEditPlanForm(pos)} className="p-1.5 rounded-lg text-thb-text-muted hover:text-teal-500 hover:bg-teal-50 transition-colors" title="Edit position"><FiEdit2 className="w-3.5 h-3.5" /></button>
                        <button onClick={() => setDeletePlanId(deletePlanId === pos.id ? null : pos.id)} className="p-1.5 rounded-lg text-thb-text-muted hover:text-red-500 hover:bg-red-50 transition-colors" title="Delete position"><FiTrash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    )}
                  </div>
                </div>

                {deletePlanId === pos.id && (
                  <div className="mb-3 p-3 bg-red-50 rounded-lg flex items-center justify-between">
                    <span className="text-sm text-red-700">Delete &quot;{pos.positionTitle}&quot; and its candidates?</span>
                    <div className="flex items-center gap-2">
                      <button onClick={() => handleDeletePlan(pos.id)} disabled={deleting} className="px-3 py-1.5 bg-red-500 text-white text-xs font-medium rounded-lg hover:bg-red-600 transition-colors">{deleting ? 'Deleting...' : 'Confirm'}</button>
                      <button onClick={() => setDeletePlanId(null)} className="px-3 py-1.5 border border-thb-border text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors">Cancel</button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {pos.candidates.map(candidate => {
                    const readyBadge = getReadinessBadge(candidate.readinessLevel);
                    return (
                      <div key={candidate.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2 bg-slate-50 rounded-lg">
                        <div className="flex items-center gap-3">
                          <div>
                            <p className="text-sm font-medium text-thb-text-primary">{fullName(candidate.employee)}</p>
                            <p className="text-xs text-thb-text-muted">
                              {candidate.employee?.designation?.title || '—'} &middot; {candidate.employee?.department?.name || 'No department'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={readyBadge.className}>{readyBadge.label}</span>
                          {candidate.developmentNeeds && <span className="text-xs text-amber-600 truncate max-w-[160px]" title={candidate.developmentNeeds}>{candidate.developmentNeeds}</span>}
                          {isAdmin && (
                            <div className="flex items-center gap-1">
                              <button onClick={() => openEditCandidate(pos, candidate)} className="p-1.5 rounded-lg text-thb-text-muted hover:text-teal-500 hover:bg-teal-50 transition-colors" title="Edit candidate"><FiEdit2 className="w-3.5 h-3.5" /></button>
                              <button onClick={() => setDeleteCandidate({ plan: pos, candidate })} className="p-1.5 rounded-lg text-thb-text-muted hover:text-red-500 hover:bg-red-50 transition-colors" title="Remove candidate"><FiTrash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {pos.candidates.length === 0 && <p className="text-xs text-thb-text-muted italic">No successors identified</p>}
                  {isAdmin && (
                    <button onClick={() => openAddCandidateForm(pos.id)} className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-600 hover:text-teal-700">
                      <FiPlus className="w-3 h-3" />Add candidate to this position
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Readiness Score Cards */}
          {filteredCandidates.length > 0 && (
            <div className="thb-card p-4">
              <h3 className="text-xs font-semibold text-thb-text-secondary uppercase tracking-wider mb-3">Readiness Scoring</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredCandidates.map(c => {
                  const readyBadge = getReadinessBadge(c.readinessLevel);
                  return (
                    <div key={c.id} className="p-3 border border-thb-border rounded-lg">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-sm font-medium text-thb-text-primary">{fullName(c.employee)}</p>
                        <span className={readyBadge.className}>{readyBadge.label}</span>
                      </div>
                      <p className="text-xs text-thb-text-muted mb-1">
                        {c.employee?.designation?.title || '—'} &middot; {c.employee?.department?.name || 'No department'}
                      </p>
                      <div className="space-y-1 mt-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-thb-text-secondary">Development</span>
                          <span className="text-green-600 font-medium truncate ml-2 max-w-[150px]">{c.developmentNeeds || 'None'}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Remove candidate confirmation inline */}
          {deleteCandidate && (
            <div className="thb-card p-4 border-l-4 border-l-red-500 bg-red-50">
              <div className="flex items-center justify-between">
                <span className="text-sm text-red-700 font-medium">Remove &quot;{fullName(deleteCandidate.candidate.employee)}&quot; from &quot;{deleteCandidate.plan.positionTitle}&quot;?</span>
                <div className="flex items-center gap-2">
                  <button onClick={handleRemoveCandidate} disabled={deleting} className="px-3 py-1.5 bg-red-500 text-white text-xs font-medium rounded-lg hover:bg-red-600 transition-colors">{deleting ? 'Removing...' : 'Confirm'}</button>
                  <button onClick={() => setDeleteCandidate(null)} className="px-3 py-1.5 border border-thb-border text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors">Cancel</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Risk Assessment */}
      {activeTab === 'risk' && (
        <div className="space-y-4">
          <div className="thb-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-thb-border bg-slate-50/50">
                    <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-secondary uppercase tracking-wider">Position</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-secondary uppercase tracking-wider">Department</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-secondary uppercase tracking-wider">Successors</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-secondary uppercase tracking-wider">Risk Level</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-thb-text-secondary uppercase tracking-wider">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-thb-text-muted">Loading…</td></tr>
                  ) : filteredPlans.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-12 text-center">
                        <FiAlertTriangle className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
                        <p className="text-thb-text-secondary font-medium">No positions found</p>
                        <p className="text-sm text-thb-text-muted mt-1">No succession plans exist yet</p>
                      </td>
                    </tr>
                  ) : filteredPlans.map(p => {
                    const riskBadge = getRiskBadge(p.riskLevel);
                    return (
                      <tr key={p.id} className="border-b border-thb-border/50 hover:bg-slate-50/50 transition-colors">
                        <td className="px-4 py-3 text-sm font-medium text-thb-text-primary">{p.positionTitle}</td>
                        <td className="px-4 py-3 text-sm text-thb-text-secondary">{p.department?.name || '—'}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {p.candidates.map(c => (
                              <span key={c.id} className="thb-badge thb-badge-primary">{fullName(c.employee)}</span>
                            ))}
                            {p.candidates.length === 0 && <span className="text-xs text-thb-text-muted italic">None identified</span>}
                          </div>
                        </td>
                        <td className="px-4 py-3"><span className={riskBadge.className}>{riskBadge.label}</span></td>
                        <td className="px-4 py-3 text-sm text-thb-text-secondary truncate max-w-[200px]">{p.notes || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Risk Summary — computed from real plans */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {(['critical', 'high', 'medium', 'low'] as const).map(level => {
              const count = plans.filter(p => p.riskLevel === level).length;
              return (
                <div key={level} className="thb-card p-4">
                  <p className="text-xs font-medium text-thb-text-secondary">{level.charAt(0).toUpperCase() + level.slice(1)} Risk</p>
                  <p className={`text-xl font-bold mt-1 ${level === 'critical' ? 'text-red-600' : level === 'high' ? 'text-orange-600' : level === 'medium' ? 'text-amber-600' : 'text-emerald-600'}`}>{count}</p>
                  <p className="text-xs text-thb-text-muted">positions</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 9-Box Grid — kept as structure, honestly empty: the succession API
          stores readiness but no performance/potential ratings, so there is
          nothing real to place in the grid yet. */}
      {activeTab === 'grid' && (
        <div className="space-y-4">
          <div className="thb-card p-6 text-center">
            <FiTarget className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
            <p className="text-thb-text-secondary font-medium">No 9-box placements yet</p>
            <p className="text-sm text-thb-text-muted mt-1">
              The 9-box grid needs performance and potential ratings for each candidate — the succession
              backend does not store those yet, so no cells are filled rather than guessed.
            </p>
          </div>
          <div className="thb-card p-6">
            <h3 className="text-sm font-semibold text-thb-text-secondary mb-4">9-Box Grid: Performance vs Potential</h3>
            <div className="overflow-x-auto">
              <div className="min-w-[500px]">
                {/* Column Headers */}
                <div className="grid grid-cols-4 gap-2 mb-2">
                  <div />
                  <div className="text-center text-xs font-semibold text-thb-text-secondary">Low Potential</div>
                  <div className="text-center text-xs font-semibold text-thb-text-secondary">Medium Potential</div>
                  <div className="text-center text-xs font-semibold text-thb-text-secondary">High Potential</div>
                </div>
                {/* Grid rows: High perf at top, Low perf at bottom */}
                {(['High', 'Medium', 'Low'] as const).map(perf => (
                  <div key={perf} className="grid grid-cols-4 gap-2 mb-2">
                    <div className="flex items-center justify-end pr-2">
                      <span className="text-xs font-semibold text-thb-text-secondary">{perf} Perf</span>
                    </div>
                    {(['Low', 'Medium', 'High'] as const).map(pot => (
                      <div key={`${perf}-${pot}`} className="border rounded-lg p-3 min-h-[100px] bg-slate-50 border-slate-200">
                        <p className="text-[10px] font-semibold text-thb-text-muted mb-1">
                          {perf === 'High' && pot === 'High' ? 'Stars' : perf === 'Medium' && pot === 'High' ? 'High Potentials' : perf === 'Medium' && pot === 'Medium' ? 'Core Contributors' : '—'}
                        </p>
                        <p className="text-[10px] text-thb-text-muted italic">No candidates</p>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
