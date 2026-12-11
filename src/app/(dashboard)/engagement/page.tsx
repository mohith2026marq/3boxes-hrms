'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  FiHeart,
  FiThumbsUp,
  FiActivity,
  FiZap,
  FiAward,
  FiPlus,
  FiX,
  FiSearch,
  FiTrash2,
  FiStar,
} from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuthStore } from '@/store/authStore';
import { getAuthHeaders } from '@/lib/token-storage';
import ModuleTips from '@/components/ModuleTips';
import ModuleWorkflow from '@/components/ModuleWorkflow';

/* W2B-ACCOUNTS / Fix 3 — this page is now wired to the REAL engagement API.
   Contracts (src/app/api/engagement/route.ts):
     GET  /api/engagement                    → { surveys, total }
          survey: { id, title, description, type, status, anonymous,
                    targetAudience, questions (JSON string), startDate,
                    endDate, createdAt, _count: { responses } }
     GET  /api/engagement?type=recognitions  → { recognitions }
          recognition: { id, type, title, message, points, category,
                         createdAt, fromEmployee, toEmployee }
     POST /api/engagement                    → create survey { title, questions }
     POST /api/engagement { action: 'recognition', toId, message, category }
     DELETE /api/engagement/[id]             → delete survey
   The fabricated "AI Insights" sentiment (78 / "295 feedback entries" /
   hardcoded themes) was removed — the API has no insights field, so the tab
   honestly says "No insights yet". Response-rate / avg-score figures that the
   backend does not compute were removed rather than invented. Wellness has
   no backend at all and shows an empty state. */

/* ── Types (API shapes) ── */
interface Survey {
  id: string;
  title: string;
  description: string | null;
  type: string;
  status: string;
  anonymous: boolean;
  targetAudience: string;
  questions: string;
  createdAt: string;
  _count: { responses: number };
}

interface Recognition {
  id: string;
  type: string;
  title: string;
  message: string;
  points: number;
  category: string;
  createdAt: string;
  fromEmployee: { id: string; firstName: string; lastName: string } | null;
  toEmployee: { id: string; firstName: string; lastName: string } | null;
}

interface EmployeeOption {
  id: string;
  firstName: string;
  lastName: string;
}

/* ── Helpers ── */
function fullName(e: { firstName?: string | null; lastName?: string | null } | null | undefined): string {
  if (!e) return 'Unknown';
  return [e.firstName, e.lastName].filter(Boolean).join(' ') || 'Unknown';
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/* Survey questions arrive as a JSON string — parse defensively */
function parseQuestions(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((q: unknown) => {
      if (typeof q === 'string') return q;
      if (q && typeof q === 'object' && 'text' in (q as Record<string, unknown>)) return String((q as Record<string, unknown>).text);
      return String(q);
    }).filter(Boolean);
  } catch {
    return [];
  }
}

function getSurveyStatusBadge(status: string) {
  const map: Record<string, string> = {
    draft: 'thb-badge thb-badge-warning',
    active: 'bg-emerald-50 text-emerald-700 thb-badge',
    closed: 'bg-slate-100 text-slate-600 thb-badge',
  };
  const labels: Record<string, string> = { draft: 'Draft', active: 'Active', closed: 'Closed' };
  return { className: map[status] || 'thb-badge thb-badge-info', label: labels[status] || status };
}

function getCategoryBadge(category: string) {
  const map: Record<string, string> = {
    general: 'thb-badge thb-badge-info',
    performance: 'bg-green-50 text-green-700 thb-badge',
    culture: 'bg-teal-50 text-teal-700 thb-badge',
    leadership: 'bg-amber-50 text-amber-700 thb-badge',
  };
  const labels: Record<string, string> = {
    general: 'General', performance: 'Performance', culture: 'Culture', leadership: 'Leadership',
  };
  return { className: map[category] || 'thb-badge thb-badge-info', label: labels[category] || category };
}

const initialSurveyForm = {
  title: '',
  questionText: '',
};

const initialRecognitionForm = {
  toId: '',
  category: 'general',
  message: '',
};

/* ── Tips & Workflow ── */
const engagementTips = [
  { title: 'Pulse Surveys', description: 'Conduct regular short surveys to gauge employee sentiment and catch issues before they escalate.' },
  { title: 'Recognition Programs', description: 'Implement peer-to-peer and manager recognition programs to boost morale and reinforce positive behaviors.' },
  { title: 'Feedback Culture', description: 'Foster a culture of continuous feedback where employees feel safe to share ideas and concerns openly.' },
  { title: 'Team Activities', description: 'Organize team-building and wellness activities to strengthen bonds and improve collaboration.' },
  { title: 'Sentiment Analysis', description: 'Leverage AI-powered sentiment analysis to identify trends and proactively address engagement gaps.' },
];

const engagementWorkflowSteps = [
  { step: 1, title: 'Launch Pulse Survey', description: 'Design and deploy targeted surveys to measure current engagement levels' },
  { step: 2, title: 'Collect Responses', description: 'Gather employee feedback across teams and departments with anonymity' },
  { step: 3, title: 'Analyze Results', description: 'Process survey data and identify engagement patterns and trends' },
  { step: 4, title: 'Identify Areas for Improvement', description: 'Pinpoint specific teams or themes that need attention and action' },
  { step: 5, title: 'Design Action Plans', description: 'Create targeted initiatives addressing the identified engagement gaps' },
  { step: 6, title: 'Implement Initiatives', description: 'Roll out engagement programs, recognition schemes, and wellness activities' },
  { step: 7, title: 'Measure Impact', description: 'Track the effectiveness of initiatives through follow-up surveys and metrics' },
  { step: 8, title: 'Iterate & Improve', description: 'Refine strategies based on results and continuously improve engagement' },
];

/* ── Component ── */
export default function EngagementPage() {
  const { user } = useAuthStore();
  const isAdmin = ['super_admin', 'tenant_admin', 'ceo', 'admin'].includes(user?.role || '');

  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [recognitions, setRecognitions] = useState<Recognition[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'surveys' | 'recognition' | 'wellness' | 'ai'>('surveys');

  const [showSurveyForm, setShowSurveyForm] = useState(false);
  const [surveyForm, setSurveyForm] = useState(initialSurveyForm);
  const [submitting, setSubmitting] = useState(false);

  const [showRecognitionForm, setShowRecognitionForm] = useState(false);
  const [recognitionForm, setRecognitionForm] = useState(initialRecognitionForm);
  const [postingRecognition, setPostingRecognition] = useState(false);

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  /* Fetch real surveys + recognitions */
  const fetchData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [surveyRes, recRes] = await Promise.all([
        fetch('/api/engagement', { headers: getAuthHeaders() }),
        fetch('/api/engagement?type=recognitions', { headers: getAuthHeaders() }),
      ]);
      const surveyData = await surveyRes.json().catch(() => ({}));
      const recData = await recRes.json().catch(() => ({}));
      if (!surveyRes.ok) throw new Error(surveyData.error || 'Failed to load surveys');
      if (!recRes.ok) throw new Error(recData.error || 'Failed to load recognitions');
      setSurveys(surveyData.surveys || []);
      setRecognitions(recData.recognitions || []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load engagement data';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { queueMicrotask(() => { fetchData(); }); }, [fetchData]);

  /* Real employee picker for the recognition form */
  useEffect(() => {
    queueMicrotask(async () => {
      try {
        const res = await fetch('/api/employees?limit=200', { headers: getAuthHeaders() });
        if (res.ok) {
          const data = await res.json();
          setEmployees((data.employees || []).map((e: EmployeeOption) => ({ id: e.id, firstName: e.firstName, lastName: e.lastName })));
        }
      } catch { /* picker stays empty */ }
    });
  }, []);

  /* Stats — all real counts from the API */
  const totalSurveys = surveys.length;
  const totalResponses = surveys.reduce((a, s) => a + (s._count?.responses || 0), 0);
  const totalRecognition = recognitions.length;

  /* Leaderboard — computed from real recognition records */
  const leaderboard = recognitions.reduce<Record<string, { name: string; count: number; points: number }>>((acc, r) => {
    const name = fullName(r.toEmployee);
    if (!acc[name]) acc[name] = { name, count: 0, points: 0 };
    acc[name].count++;
    acc[name].points += r.points || 0;
    return acc;
  }, {});
  const sortedLeaderboard = Object.values(leaderboard).sort((a, b) => b.count - a.count);

  /* Filtered surveys */
  const filteredSurveys = surveys.filter(s => !search || s.title.toLowerCase().includes(search.toLowerCase()));
  const filteredRecognitions = recognitions.filter(r => {
    if (!search) return true;
    const q = search.toLowerCase();
    return fullName(r.toEmployee).toLowerCase().includes(q) || r.message.toLowerCase().includes(q);
  });

  /* Form handlers — real API calls */
  const handleAddSurvey = async () => {
    if (!surveyForm.title) { toast.error('Survey title is required'); return; }
    try {
      setSubmitting(true);
      const res = await fetch('/api/engagement', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          title: surveyForm.title,
          questions: surveyForm.questionText ? [surveyForm.questionText] : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create survey');
      toast.success('Survey created as draft');
      setShowSurveyForm(false);
      setSurveyForm(initialSurveyForm);
      fetchData();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to create survey');
    } finally { setSubmitting(false); }
  };

  const handleAddRecognition = async () => {
    if (!recognitionForm.toId || !recognitionForm.message) { toast.error('Please pick an employee and write a message'); return; }
    try {
      setPostingRecognition(true);
      const res = await fetch('/api/engagement', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          action: 'recognition',
          toId: recognitionForm.toId,
          type: 'kudos',
          message: recognitionForm.message,
          category: recognitionForm.category,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to post recognition');
      toast.success('Recognition posted!');
      setShowRecognitionForm(false);
      setRecognitionForm(initialRecognitionForm);
      fetchData();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to post recognition');
    } finally { setPostingRecognition(false); }
  };

  const handleDeleteSurvey = async (id: string) => {
    try {
      setDeleting(true);
      const res = await fetch(`/api/engagement/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete survey');
      toast.success('Survey deleted');
      setDeleteConfirmId(null);
      fetchData();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete survey');
    } finally { setDeleting(false); }
  };

  const tabs = [
    { key: 'surveys' as const, label: 'Pulse Surveys', icon: FiActivity },
    { key: 'recognition' as const, label: 'Recognition', icon: FiAward },
    { key: 'wellness' as const, label: 'Wellness', icon: FiHeart },
    { key: 'ai' as const, label: 'AI Insights', icon: FiZap },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-thb-text-primary flex items-center gap-2">
            <FiHeart className="w-6 h-6 text-rose-500" />
            Employee Engagement
          </h1>
          <p className="text-thb-text-secondary mt-1">Track engagement, recognition, and wellness</p>
        </div>
      </div>

      {/* Module Tips & Workflow */}
      <ModuleTips moduleKey="engagement" title="Engagement Tips" tips={engagementTips} userRole={user?.role} />
      <ModuleWorkflow moduleKey="engagement" title="How to Build Employee Engagement" subtitle="Follow this workflow to improve and sustain engagement" steps={engagementWorkflowSteps} accentColor="violet" userRole={user?.role} />

      {/* Stats Cards — real counts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-50"><FiActivity className="w-4 h-4 text-green-600" /></div>
            <div>
              <p className="text-xs font-medium text-thb-text-secondary">Pulse Surveys</p>
              <p className="text-xl font-bold text-thb-text-primary">{totalSurveys}</p>
            </div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-50"><FiStar className="w-4 h-4 text-emerald-600" /></div>
            <div>
              <p className="text-xs font-medium text-thb-text-secondary">Survey Responses</p>
              <p className="text-xl font-bold text-thb-text-primary">{totalResponses}</p>
            </div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-50"><FiAward className="w-4 h-4 text-amber-600" /></div>
            <div>
              <p className="text-xs font-medium text-thb-text-secondary">Recognition Given</p>
              <p className="text-xl font-bold text-thb-text-primary">{totalRecognition}</p>
            </div>
          </div>
        </div>
        <div className="thb-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-rose-50"><FiHeart className="w-4 h-4 text-rose-600" /></div>
            <div>
              <p className="text-xs font-medium text-thb-text-secondary">Active Programs</p>
              <p className="text-xl font-bold text-thb-text-primary">0</p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-thb-border overflow-x-auto">
        {tabs.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)} className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${activeTab === tab.key ? 'border-rose-500 text-rose-600' : 'border-transparent text-thb-text-secondary hover:text-thb-text-primary'}`}>
            <tab.icon className="w-4 h-4" />{tab.label}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-thb-text-muted" />
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search..." className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400" />
        </div>
      </div>

      {/* Load error */}
      {loadError && !loading && (
        <div className="thb-card p-6 text-center">
          <FiActivity className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-thb-text-secondary font-medium">Couldn&apos;t load engagement data</p>
          <p className="text-sm text-thb-text-muted mt-1">{loadError}</p>
          <button onClick={() => fetchData()} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-rose-500 text-white hover:bg-rose-600">
            Try again
          </button>
        </div>
      )}

      {/* Surveys Tab */}
      {activeTab === 'surveys' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-thb-text-secondary">Pulse Surveys</h3>
            {isAdmin && (
              <button onClick={() => { setShowSurveyForm(!showSurveyForm); }} className="inline-flex items-center gap-2 px-3 py-2 bg-rose-500 text-white rounded-lg hover:bg-rose-600 font-medium text-xs shadow-sm transition-colors">
                <FiPlus className="w-3.5 h-3.5" />Create Survey
              </button>
            )}
          </div>

          {showSurveyForm && (
            <div id="crud-form" className="thb-card border-l-4 border-l-rose-500 animate-slide-in-down">
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-semibold text-thb-text-primary">Create Pulse Survey</h2>
                  <button onClick={() => { setShowSurveyForm(false); setSurveyForm(initialSurveyForm); }} className="p-2 rounded-lg text-thb-text-muted hover:text-thb-text-primary hover:bg-slate-100 transition-colors"><FiX className="w-5 h-5" /></button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-thb-text-secondary mb-1">Survey Title <span className="text-red-500 font-bold">*</span></label>
                    <input type="text" value={surveyForm.title} onChange={e => setSurveyForm(p => ({ ...p, title: e.target.value }))} placeholder="e.g., Q2 2026 Pulse" className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-thb-text-secondary mb-1">Initial Question</label>
                    <input type="text" value={surveyForm.questionText} onChange={e => setSurveyForm(p => ({ ...p, questionText: e.target.value }))} placeholder="e.g., How satisfied are you?" className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400" />
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs text-thb-text-muted">New surveys are created as drafts — activate them from the survey record once you are ready to collect responses.</p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-3 mt-4 pt-4 border-t border-thb-border">
                  <button onClick={() => { setShowSurveyForm(false); setSurveyForm(initialSurveyForm); }} className="px-4 py-2.5 rounded-lg border border-thb-border text-sm font-medium text-thb-text-secondary hover:bg-slate-50 transition-colors">Cancel</button>
                  <button onClick={handleAddSurvey} disabled={submitting} className="px-6 py-2.5 rounded-lg bg-rose-500 text-white text-sm font-medium hover:bg-rose-600 disabled:opacity-50 shadow-sm shadow-rose-500/25 transition-colors">{submitting ? 'Creating...' : 'Create'}</button>
                </div>
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 2 }).map((_, i) => <div key={i} className="thb-card p-4 animate-pulse"><div className="h-4 bg-slate-200 rounded w-1/3 mb-3" /><div className="h-3 bg-slate-200 rounded w-2/3" /></div>)}
            </div>
          ) : filteredSurveys.length === 0 ? (
            <div className="thb-card p-6 text-center">
              <FiActivity className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No surveys yet</p>
              <p className="text-sm text-thb-text-muted mt-1">
                {isAdmin ? 'Create a pulse survey to start collecting responses' : 'No pulse surveys have been created yet'}
              </p>
            </div>
          ) : filteredSurveys.map(s => {
            const statusBadge = getSurveyStatusBadge(s.status);
            const questions = parseQuestions(s.questions);
            return (
              <div key={s.id} className="thb-card p-4">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="text-sm font-semibold text-thb-text-primary">{s.title}</p>
                    <p className="text-xs text-thb-text-muted mt-0.5">Created {formatDate(s.createdAt)} &middot; {s._count?.responses || 0} response{(s._count?.responses || 0) === 1 ? '' : 's'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={statusBadge.className}>{statusBadge.label}</span>
                    {isAdmin && (
                      <button onClick={() => setDeleteConfirmId(deleteConfirmId === s.id ? null : s.id)} className="p-1.5 rounded-lg text-thb-text-muted hover:text-red-500 hover:bg-red-50 transition-colors"><FiTrash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </div>
                </div>
                {deleteConfirmId === s.id && (
                  <div className="mb-3 p-3 bg-red-50 rounded-lg flex items-center justify-between">
                    <span className="text-sm text-red-700">Delete this survey?</span>
                    <div className="flex items-center gap-2">
                      <button onClick={() => handleDeleteSurvey(s.id)} disabled={deleting} className="px-3 py-1.5 bg-red-500 text-white text-xs font-medium rounded-lg hover:bg-red-600 transition-colors">{deleting ? 'Deleting...' : 'Confirm'}</button>
                      <button onClick={() => setDeleteConfirmId(null)} className="px-3 py-1.5 border border-thb-border text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors">Cancel</button>
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-4 mb-3">
                  <div><p className="text-xs text-thb-text-muted">Responses</p><p className="text-lg font-bold text-thb-text-primary">{s._count?.responses || 0}</p></div>
                  <div><p className="text-xs text-thb-text-muted">Questions</p><p className="text-lg font-bold text-thb-text-primary">{questions.length}</p></div>
                  <div><p className="text-xs text-thb-text-muted">Type</p><p className="text-lg font-bold text-thb-text-primary capitalize">{s.type || 'pulse'}</p></div>
                </div>
                {questions.length > 0 && (
                  <div className="space-y-2 border-t border-thb-border pt-3">
                    {questions.map((q, idx) => (
                      <div key={idx} className="flex items-center justify-between">
                        <p className="text-xs text-thb-text-secondary">{q}</p>
                        <span className="text-xs text-thb-text-muted ml-2">No scores yet</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Recognition Tab */}
      {activeTab === 'recognition' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-thb-text-secondary">Recognition Feed</h3>
            <button onClick={() => setShowRecognitionForm(!showRecognitionForm)} className="inline-flex items-center gap-2 px-3 py-2 bg-rose-500 text-white rounded-lg hover:bg-rose-600 font-medium text-xs shadow-sm transition-colors">
              <FiPlus className="w-3.5 h-3.5" />Give Kudos
            </button>
          </div>

          {showRecognitionForm && (
            <div id="crud-form" className="thb-card border-l-4 border-l-amber-500 animate-slide-in-down">
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-semibold text-thb-text-primary">Give Recognition</h2>
                  <button onClick={() => { setShowRecognitionForm(false); setRecognitionForm(initialRecognitionForm); }} className="p-2 rounded-lg text-thb-text-muted hover:text-thb-text-primary hover:bg-slate-100 transition-colors"><FiX className="w-5 h-5" /></button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-thb-text-secondary mb-1">To Employee <span className="text-red-500 font-bold">*</span></label>
                    <select value={recognitionForm.toId} onChange={e => setRecognitionForm(p => ({ ...p, toId: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 bg-white">
                      <option value="">Select employee...</option>
                      {employees.map(e => <option key={e.id} value={e.id}>{fullName(e)}</option>)}
                    </select>
                    {employees.length === 0 && <p className="text-xs text-thb-text-muted mt-1">No employees available to recognize yet.</p>}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-thb-text-secondary mb-1">Category</label>
                    <select value={recognitionForm.category} onChange={e => setRecognitionForm(p => ({ ...p, category: e.target.value }))} className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 bg-white">
                      <option value="general">General</option><option value="performance">Performance</option><option value="culture">Culture</option><option value="leadership">Leadership</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-thb-text-secondary mb-1">Message <span className="text-red-500 font-bold">*</span></label>
                    <textarea rows={2} value={recognitionForm.message} onChange={e => setRecognitionForm(p => ({ ...p, message: e.target.value }))} placeholder="What did they do well?" className="w-full px-3 py-2.5 rounded-lg border border-thb-border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 resize-none" />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-3 mt-4 pt-4 border-t border-thb-border">
                  <button onClick={() => { setShowRecognitionForm(false); setRecognitionForm(initialRecognitionForm); }} className="px-4 py-2.5 rounded-lg border border-thb-border text-sm font-medium text-thb-text-secondary hover:bg-slate-50 transition-colors">Cancel</button>
                  <button onClick={handleAddRecognition} disabled={postingRecognition} className="px-6 py-2.5 rounded-lg bg-amber-500 text-white text-sm font-medium hover:bg-amber-600 shadow-sm shadow-amber-500/25 transition-colors">{postingRecognition ? 'Posting...' : 'Post Recognition'}</button>
                </div>
              </div>
            </div>
          )}

          {/* Leaderboard */}
          {sortedLeaderboard.length > 0 && (
            <div className="thb-card p-4">
              <h4 className="text-xs font-semibold text-thb-text-secondary uppercase tracking-wider mb-3 flex items-center gap-2"><FiAward className="w-4 h-4 text-amber-500" />Recognition Leaderboard</h4>
              <div className="space-y-2">
                {sortedLeaderboard.map((entry, i) => (
                  <div key={entry.name} className="flex items-center justify-between py-2 px-3 rounded-lg bg-slate-50">
                    <div className="flex items-center gap-3">
                      <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${i === 0 ? 'bg-amber-100 text-amber-700' : i === 1 ? 'bg-slate-200 text-slate-600' : i === 2 ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-thb-text-muted'}`}>{i + 1}</span>
                      <span className="text-sm font-medium text-thb-text-primary">{entry.name}</span>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-thb-text-muted">
                      <span>{entry.count} recognition{entry.count > 1 ? 's' : ''}</span>
                      <span className="flex items-center gap-1"><FiStar className="w-3 h-3" />{entry.points} pts</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Feed */}
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 2 }).map((_, i) => <div key={i} className="thb-card p-4 animate-pulse"><div className="h-4 bg-slate-200 rounded w-1/3 mb-3" /><div className="h-3 bg-slate-200 rounded w-2/3" /></div>)}
            </div>
          ) : filteredRecognitions.length === 0 ? (
            <div className="thb-card p-6 text-center">
              <FiAward className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
              <p className="text-thb-text-secondary font-medium">No recognition posts yet</p>
              <p className="text-sm text-thb-text-muted mt-1">Give kudos to a teammate to start the feed</p>
            </div>
          ) : filteredRecognitions.map(r => {
            const catBadge = getCategoryBadge(r.category);
            return (
              <div key={r.id} className="thb-card p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-semibold text-thb-text-primary">{fullName(r.fromEmployee)}</span>
                      <span className="text-xs text-thb-text-muted">recognized</span>
                      <span className="text-sm font-semibold text-thb-text-primary">{fullName(r.toEmployee)}</span>
                    </div>
                    <span className={catBadge.className}>{catBadge.label}</span>
                  </div>
                  <span className="text-xs text-thb-text-muted">{formatDate(r.createdAt)}</span>
                </div>
                {r.title && <p className="text-sm font-medium text-thb-text-primary mt-2">{r.title}</p>}
                <p className="text-sm text-thb-text-secondary mt-2">{r.message}</p>
                <div className="mt-3 flex items-center gap-4">
                  <span
                    className="flex items-center gap-1.5 text-xs font-medium text-thb-text-muted"
                    title="Reactions are not supported by the recognition backend yet"
                  >
                    <FiThumbsUp className="w-3.5 h-3.5" />Reactions coming later
                  </span>
                  {r.points > 0 && (
                    <span className="flex items-center gap-1.5 text-xs font-medium text-amber-600">
                      <FiStar className="w-3.5 h-3.5" />{r.points} pts
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Wellness Tab */}
      {activeTab === 'wellness' && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-thb-text-secondary">Wellness Programs</h3>
          <div className="thb-card p-6 text-center">
            <FiHeart className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
            <p className="text-thb-text-secondary font-medium">No wellness programs yet</p>
            <p className="text-sm text-thb-text-muted mt-1">
              No wellness backend is configured yet — programs cannot be created or tracked here.
            </p>
          </div>
        </div>
      )}

      {/* AI Insights Tab */}
      {activeTab === 'ai' && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-thb-text-secondary flex items-center gap-2"><FiZap className="w-4 h-4 text-amber-500" />AI Sentiment Analysis</h3>
          <div className="thb-card p-6 text-center">
            <FiZap className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
            <p className="text-thb-text-secondary font-medium">No insights yet</p>
            <p className="text-sm text-thb-text-muted mt-1">
              The engagement API does not return sentiment insights yet — nothing is shown rather than guessed.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
