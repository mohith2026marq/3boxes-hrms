'use client';

import { useState, Suspense } from 'react';
import {
  FiTrendingUp, FiFileText, FiAlertCircle,
  FiRefreshCw, FiSearch, FiChevronRight,
  FiBookOpen, FiCreditCard, FiBarChart2, FiDollarSign,
  FiGrid, FiSettings, FiPieChart,
} from 'react-icons/fi';
import ModuleDashboardShell, { DashboardTabConfig } from '@/components/ModuleDashboardShell';
/* Task 156-d — shared SmartHR widgets: the shell renders the gradient banner. */
import { Panel } from '@/components/dashboard/smarthr-widgets';

/* W2B-ACCOUNTS — honesty fix.
   This module has NO accounting backend: there is no /api/accounts, no
   ledger/bill/invoice-engine-for-accounts store. The previous version
   rendered fabricated ₹ stats, charts and transaction tables (hardcoded
   demo arrays). Every one of those is now an honest empty state; tables
   keep their headers with zero rows + an empty-state row. No numbers are
   invented. When an accounting backend lands, these panels can be wired
   to it. */

/* ── Shared honest empty state (pattern used across the codebase) ── */

function AccountingEmpty({ thing, icon }: { thing: string; icon: React.ReactNode }) {
  return (
    <div className="text-center py-12">
      <div className="flex justify-center mb-3">{icon}</div>
      <p className="text-thb-text-secondary font-medium">
        No {thing} yet — this module has no accounting backend configured yet
      </p>
      <p className="text-sm text-thb-text-muted mt-1">
        Connect an accounting integration under Settings to get started
      </p>
    </div>
  );
}

function EmptyRow({ colSpan, thing, icon }: { colSpan: number; thing: string; icon: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-12 text-center">
        <div className="flex justify-center mb-3">{icon}</div>
        <p className="text-thb-text-secondary font-medium">
          No {thing} yet — this module has no accounting backend configured yet
        </p>
        <p className="text-sm text-thb-text-muted mt-1">
          Connect an accounting integration under Settings to get started
        </p>
      </td>
    </tr>
  );
}

type TabKey = 'overview' | 'chart-of-accounts' | 'journal-entries' | 'general-ledger' | 'financial-statements';

const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  { key: 'overview', label: 'Overview', icon: <FiBarChart2 className="w-4 h-4" /> },
  { key: 'chart-of-accounts', label: 'Chart of Accounts', icon: <FiBookOpen className="w-4 h-4" /> },
  { key: 'journal-entries', label: 'Journal Entries', icon: <FiFileText className="w-4 h-4" /> },
  { key: 'general-ledger', label: 'General Ledger', icon: <FiCreditCard className="w-4 h-4" /> },
  { key: 'financial-statements', label: 'Financial Statements', icon: <FiTrendingUp className="w-4 h-4" /> },
];

/* ── ModuleDashboardShell Tabs ── */
const accountsShellTabs: DashboardTabConfig[] = [
  { label: 'Overview', key: 'overview', icon: <FiGrid className="w-4 h-4" /> },
  { label: 'Reports', key: 'reports', icon: <FiFileText className="w-4 h-4" />, isNew: true },
  { label: 'Settings', key: 'settings', icon: <FiSettings className="w-4 h-4" />, isNew: true },
];

function AccountsReportsPlaceholder() {
  return (
    <div className="flex flex-col items-center py-8">
      <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center shadow-lg mb-4">
        <FiFileText className="w-7 h-7 text-white" />
      </div>
      <h3 className="text-lg font-bold text-thb-text-primary mb-1">Reports & Analytics</h3>
      <p className="text-sm text-thb-text-secondary text-center max-w-md mb-4">
        Financial statements, trial balance, and custom accounting reports
      </p>
      <a href="/accounts/reports" className="inline-flex items-center gap-2 px-5 py-2.5 bg-green-500 hover:bg-green-600 text-white rounded-lg text-sm font-medium transition-colors">
        <FiBarChart2 className="w-4 h-4" /> Go to Reports
      </a>
    </div>
  );
}

function AccountsSettingsPlaceholder() {
  return (
    <div className="flex flex-col items-center py-8">
      <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-slate-500 to-slate-700 flex items-center justify-center shadow-lg mb-4">
        <FiSettings className="w-7 h-7 text-white" />
      </div>
      <h3 className="text-lg font-bold text-thb-text-primary mb-1">Settings & Configuration</h3>
      <p className="text-sm text-thb-text-secondary text-center max-w-md mb-4">
        Configure fiscal year, currency, tax settings, and automation preferences
      </p>
      <a href="/accounts/settings" className="inline-flex items-center gap-2 px-5 py-2.5 bg-green-500 hover:bg-green-600 text-white rounded-lg text-sm font-medium transition-colors">
        <FiSettings className="w-4 h-4" /> Go to Settings
      </a>
    </div>
  );
}

export default function AccountsPage() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center py-20"><div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" /></div>}>
      <AccountsPageContent />
    </Suspense>
  );
}

function AccountsPageContent() {
  return (
    <ModuleDashboardShell
      moduleKey="accounts"
      moduleLabel="Accounts & Finance"
      title="Accounts Dashboard"
      trail={['Accounts', 'Dashboard']}
      moduleIcon={<FiCreditCard className="w-5 h-5 text-white" />}
      gradientColor="from-emerald-500 to-green-600"
      tabs={accountsShellTabs}
      overviewContent={<AccountsContent />}
      children={{
        reports: <AccountsReportsPlaceholder />,
        settings: <AccountsSettingsPlaceholder />,
      }}
    />
  );
}

function AccountsContent() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState('all');

  return (
    <div className="space-y-6">
      {/* Task 156 — the shell renders the SmartHR gradient banner. */}

      {/* Stats Row — honest: no accounting backend exists, so there is nothing
          to summarise. The fabricated ₹ stat cards were removed here. */}
      <div className="thb-card p-6">
        <AccountingEmpty
          thing="financial data"
          icon={<FiBarChart2 className="w-10 h-10 text-thb-text-muted" />}
        />
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <button
          disabled
          title="No accounting backend configured yet — journal entries cannot be recorded"
          className="thb-card p-4 flex items-center gap-3 text-left group opacity-60 cursor-not-allowed"
        >
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-green-500 to-emerald-600 text-white shadow-sm"><FiFileText className="w-5 h-5" /></div>
          <div>
            <p className="text-sm font-semibold text-thb-text-primary">New Journal Entry</p>
            <p className="text-xs text-thb-text-secondary">No accounting backend yet</p>
          </div>
        </button>
        <button onClick={() => window.location.href = '/accounts/bills'} className={`thb-card p-4 flex items-center gap-3 hover:shadow-md transition-all text-left group`}>
          <div className={`p-2.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm`}><FiCreditCard className="w-5 h-5" /></div>
          <div>
            <p className="text-sm font-semibold text-thb-text-primary group-hover:text-green-600 transition-colors">Record Payment</p>
            <p className="text-xs text-thb-text-secondary">Click to proceed</p>
          </div>
          <FiChevronRight className="w-4 h-4 text-thb-text-muted ml-auto group-hover:text-green-500 transition-colors" />
        </button>
        <button onClick={() => window.location.href = '/accounts/bank-reconciliation'} className={`thb-card p-4 flex items-center gap-3 hover:shadow-md transition-all text-left group`}>
          <div className={`p-2.5 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm`}><FiRefreshCw className="w-5 h-5" /></div>
          <div>
            <p className="text-sm font-semibold text-thb-text-primary group-hover:text-green-600 transition-colors">Bank Reconciliation</p>
            <p className="text-xs text-thb-text-secondary">Click to proceed</p>
          </div>
          <FiChevronRight className="w-4 h-4 text-thb-text-muted ml-auto group-hover:text-green-500 transition-colors" />
        </button>
        <button onClick={() => window.location.href = '/accounts/reports'} className={`thb-card p-4 flex items-center gap-3 hover:shadow-md transition-all text-left group`}>
          <div className={`p-2.5 rounded-xl bg-gradient-to-br from-teal-500 to-pink-600 text-white shadow-sm`}><FiBarChart2 className="w-5 h-5" /></div>
          <div>
            <p className="text-sm font-semibold text-thb-text-primary group-hover:text-green-600 transition-colors">Generate Report</p>
            <p className="text-xs text-thb-text-secondary">Click to proceed</p>
          </div>
          <FiChevronRight className="w-4 h-4 text-thb-text-muted ml-auto group-hover:text-green-500 transition-colors" />
        </button>
      </div>

      {/* Internal Tab Navigation */}
      <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1 overflow-x-auto">
        {tabs.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all duration-200 ${activeTab === tab.key ? 'bg-white text-thb-text-primary shadow-sm' : 'text-thb-text-secondary hover:text-thb-text-primary hover:bg-white/50'}`}>
            <span className={activeTab === tab.key ? 'text-[#3A57C4]' : 'text-thb-text-secondary'}>{tab.icon}</span>
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Revenue vs Expenses — SmartHR Panel */}
            <Panel title="Revenue vs Expenses" icon={<FiTrendingUp className="w-4 h-4" />} accent="text-[#10B981]">
              <AccountingEmpty thing="revenue or expense data" icon={<FiTrendingUp className="w-10 h-10 text-thb-text-muted" />} />
            </Panel>
            {/* Account Balances PieChart — SmartHR Panel */}
            <Panel title="Account Balances Distribution" icon={<FiDollarSign className="w-4 h-4" />} accent="text-[#6C4FD6]">
              <AccountingEmpty thing="account balances" icon={<FiPieChart className="w-10 h-10 text-thb-text-muted" />} />
            </Panel>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Budget vs Actual — SmartHR Panel */}
            <Panel title="Budget vs Actual" icon={<FiBarChart2 className="w-4 h-4" />} accent="text-[#009EFB]">
              <AccountingEmpty thing="budget data" icon={<FiBarChart2 className="w-10 h-10 text-thb-text-muted" />} />
            </Panel>
            {/* Recent Transactions — SmartHR Panel */}
            <Panel
              title="Recent Transactions"
              icon={<FiFileText className="w-4 h-4" />}
              accent="text-[#FF9B44]"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100">
                      <th className="text-left py-2 px-2 font-semibold text-thb-text-secondary">Date</th>
                      <th className="text-left py-2 px-2 font-semibold text-thb-text-secondary">Account</th>
                      <th className="text-left py-2 px-2 font-semibold text-thb-text-secondary">Description</th>
                      <th className="text-right py-2 px-2 font-semibold text-thb-text-secondary">Debit</th>
                      <th className="text-right py-2 px-2 font-semibold text-thb-text-secondary">Credit</th>
                      <th className="text-center py-2 px-2 font-semibold text-thb-text-secondary">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <EmptyRow colSpan={6} thing="transactions" icon={<FiFileText className="w-10 h-10 text-thb-text-muted" />} />
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {activeTab === 'chart-of-accounts' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input type="text" placeholder="Search accounts..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-400" />
            </div>
            <select value={filterType} onChange={e => setFilterType(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/20">
              <option value="all">All Types</option>
              <option value="Asset">Assets</option>
              <option value="Liability">Liabilities</option>
              <option value="Equity">Equity</option>
              <option value="Revenue">Revenue</option>
              <option value="Expense">Expenses</option>
            </select>
            <button
              disabled
              title="No accounting backend configured yet — accounts cannot be created here"
              className="flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg text-sm font-medium transition-colors opacity-60 cursor-not-allowed"
            >
              Add Account
            </button>
          </div>
          <div className="thb-card overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Code</th>
                  <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Account Name</th>
                  <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Type</th>
                  <th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Balance</th>
                  <th className="text-center py-3 px-4 font-semibold text-thb-text-secondary">Status</th>
                  <th className="text-center py-3 px-4 font-semibold text-thb-text-secondary">Actions</th>
                </tr>
              </thead>
              <tbody>
                <EmptyRow colSpan={6} thing="accounts" icon={<FiBookOpen className="w-10 h-10 text-thb-text-muted" />} />
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'journal-entries' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input type="text" placeholder="Search entries..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-400" />
            </div>
            <button
              disabled
              title="No accounting backend configured yet — journal entries cannot be recorded here"
              className="flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg text-sm font-medium transition-colors ml-auto opacity-60 cursor-not-allowed"
            >
              New Entry
            </button>
          </div>
          <div className="thb-card overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Entry #</th>
                  <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Date</th>
                  <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Description</th>
                  <th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Debit Total</th>
                  <th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Credit Total</th>
                  <th className="text-center py-3 px-4 font-semibold text-thb-text-secondary">Status</th>
                  <th className="text-center py-3 px-4 font-semibold text-thb-text-secondary">Actions</th>
                </tr>
              </thead>
              <tbody>
                <EmptyRow colSpan={7} thing="journal entries" icon={<FiFileText className="w-10 h-10 text-thb-text-muted" />} />
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'general-ledger' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <select disabled className="px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/20 min-w-[200px] opacity-60 cursor-not-allowed">
              <option>No accounts configured yet</option>
            </select>
            <button
              disabled
              title="No accounting backend configured yet — nothing to export"
              className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm font-medium transition-colors text-thb-text-primary ml-auto opacity-60 cursor-not-allowed"
            >
              Export
            </button>
          </div>
          <div className="thb-card overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
              <h3 className="font-semibold text-thb-text-primary">General Ledger</h3>
            </div>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Date</th>
                  <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Particulars</th>
                  <th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Debit</th>
                  <th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Credit</th>
                  <th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Balance</th>
                </tr>
              </thead>
              <tbody>
                <EmptyRow colSpan={5} thing="ledger entries" icon={<FiCreditCard className="w-10 h-10 text-thb-text-muted" />} />
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'financial-statements' && (
        <div className="space-y-6">
          {/* Balance Sheet — SmartHR Panel */}
          <Panel title="Balance Sheet" icon={<FiBookOpen className="w-4 h-4" />} accent="text-[#10B981]">
            <AccountingEmpty thing="balance sheet data" icon={<FiBookOpen className="w-10 h-10 text-thb-text-muted" />} />
          </Panel>
          {/* Income Statement — SmartHR Panel */}
          <Panel title="Income Statement (P&L)" icon={<FiTrendingUp className="w-4 h-4" />} accent="text-[#009EFB]">
            <AccountingEmpty thing="income statement data" icon={<FiAlertCircle className="w-10 h-10 text-thb-text-muted" />} />
          </Panel>
        </div>
      )}
    </div>
  );
}
