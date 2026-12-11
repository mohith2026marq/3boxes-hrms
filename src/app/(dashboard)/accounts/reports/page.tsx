'use client';

import { useState } from 'react';
import { FiDownload, FiBarChart2, FiTrendingUp, FiBookOpen, FiDollarSign, FiFileText } from 'react-icons/fi';

/* W2B-ACCOUNTS — honesty fix: no accounting backend exists, so no report can
   be generated. Every fabricated statement (balance sheet, P&L, trial
   balance, cash flow, aging) was removed; each tab keeps its card/table
   structure and shows the honest empty state. The Export button honestly
   reports there is nothing to export. */

type ReportType = 'balance-sheet' | 'income-statement' | 'cash-flow' | 'trial-balance' | 'aging';

function ReportEmpty({ icon }: { icon: React.ReactNode }) {
  return (
    <div className="text-center py-12">
      <div className="flex justify-center mb-3">{icon}</div>
      <p className="text-thb-text-secondary font-medium">
        No data for this report yet — this module has no accounting backend configured yet
      </p>
      <p className="text-sm text-thb-text-muted mt-1">
        Connect an accounting integration under Settings to get started
      </p>
    </div>
  );
}

export default function AccountsReportsPage() {
  const [activeReport, setActiveReport] = useState<ReportType>('balance-sheet');

  const reports: { key: ReportType; label: string; icon: React.ReactNode; desc: string }[] = [
    { key: 'balance-sheet', label: 'Balance Sheet', icon: <FiBookOpen className="w-5 h-5" />, desc: 'Assets, Liabilities & Equity snapshot' },
    { key: 'income-statement', label: 'Income Statement', icon: <FiTrendingUp className="w-5 h-5" />, desc: 'Revenue, Expenses & Net Income' },
    { key: 'cash-flow', label: 'Cash Flow Statement', icon: <FiDollarSign className="w-5 h-5" />, desc: 'Operating, Investing & Financing activities' },
    { key: 'trial-balance', label: 'Trial Balance', icon: <FiBarChart2 className="w-5 h-5" />, desc: 'Debit & Credit balances summary' },
    { key: 'aging', label: 'Aging Reports', icon: <FiDollarSign className="w-5 h-5" />, desc: 'Receivables & Payables by age' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-thb-text-primary">Financial Reports</h1>
          <p className="text-sm text-thb-text-secondary mt-1">Generate and export financial statements</p>
        </div>
        <button
          disabled
          title="No accounting backend configured yet — there is nothing to export"
          className="flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg text-sm font-medium opacity-60 cursor-not-allowed"
        >
          <FiDownload className="w-4 h-4" /> Export Report
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {reports.map(r => (
          <button key={r.key} onClick={() => setActiveReport(r.key)} className={`thb-card p-4 text-left hover:shadow-md transition-all ${activeReport === r.key ? 'ring-2 ring-green-500 shadow-md' : ''}`}>
            <div className={`p-2 rounded-lg inline-flex ${activeReport === r.key ? 'bg-green-500 text-white' : 'bg-slate-100 text-slate-600'} mb-2`}>{r.icon}</div>
            <p className="text-sm font-semibold text-thb-text-primary">{r.label}</p>
            <p className="text-xs text-thb-text-muted mt-0.5">{r.desc}</p>
          </button>
        ))}
      </div>

      {activeReport === 'balance-sheet' && (
        <div className="thb-card p-5">
          <h3 className="text-lg font-bold text-thb-text-primary mb-4">Balance Sheet</h3>
          <ReportEmpty icon={<FiBookOpen className="w-10 h-10 text-thb-text-muted" />} />
        </div>
      )}

      {activeReport === 'income-statement' && (
        <div className="thb-card p-5">
          <h3 className="text-lg font-bold text-thb-text-primary mb-4">Income Statement</h3>
          <ReportEmpty icon={<FiTrendingUp className="w-10 h-10 text-thb-text-muted" />} />
        </div>
      )}

      {activeReport === 'trial-balance' && (
        <div className="thb-card overflow-hidden">
          <div className="p-4 border-b border-slate-200"><h3 className="text-lg font-bold text-thb-text-primary">Trial Balance</h3></div>
          <table className="w-full text-sm">
            <thead className="bg-slate-50"><tr><th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Account</th><th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Debit</th><th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Credit</th></tr></thead>
            <tbody>
              <tr>
                <td colSpan={3} className="px-4 py-12 text-center">
                  <FiBarChart2 className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
                  <p className="text-thb-text-secondary font-medium">
                    No trial balance yet — this module has no accounting backend configured yet
                  </p>
                  <p className="text-sm text-thb-text-muted mt-1">
                    Connect an accounting integration under Settings to get started
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {activeReport === 'cash-flow' && (
        <div className="thb-card p-5">
          <h3 className="text-lg font-bold text-thb-text-primary mb-4">Cash Flow Statement</h3>
          <ReportEmpty icon={<FiDollarSign className="w-10 h-10 text-thb-text-muted" />} />
        </div>
      )}

      {activeReport === 'aging' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="thb-card p-5">
            <h3 className="text-sm font-semibold text-thb-text-primary mb-4">Accounts Receivable Aging</h3>
            <ReportEmpty icon={<FiFileText className="w-10 h-10 text-thb-text-muted" />} />
          </div>
          <div className="thb-card p-5">
            <h3 className="text-sm font-semibold text-thb-text-primary mb-4">Accounts Payable Aging</h3>
            <ReportEmpty icon={<FiFileText className="w-10 h-10 text-thb-text-muted" />} />
          </div>
        </div>
      )}
    </div>
  );
}
