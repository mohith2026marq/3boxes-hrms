'use client';

import { useState } from 'react';
import { FiRefreshCw, FiCheck, FiSearch, FiFileText } from 'react-icons/fi';

/* W2B-ACCOUNTS — honesty fix: there is no bank feed or reconciliation
   backend. The fabricated bank statement lines / book entries and the
   invented HDFC/ICICI/SBI account list were removed; both tables keep their
   headers with zero rows + empty states, the counts are computed from the
   (empty) real data set, and "Save Reconciliation" honestly reports that
   nothing can be saved. */

export default function BankReconciliationPage() {
  const [searchTerm, setSearchTerm] = useState('');

  /* No statement lines exist — counts are derived from the real (empty) set */
  const bankLines: unknown[] = [];
  const matchedCount = 0;
  const unmatchedCount = 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-thb-text-primary">Bank Reconciliation</h1>
          <p className="text-sm text-thb-text-secondary mt-1">Match bank statement lines with your book entries</p>
        </div>
        <button
          disabled
          title="No accounting backend configured yet — there is nothing to reconcile or save"
          className="flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg text-sm font-medium opacity-60 cursor-not-allowed"
        >
          <FiCheck className="w-4 h-4" /> Save Reconciliation
        </button>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="thb-card p-4">
          <p className="text-lg font-bold text-emerald-600">{matchedCount}</p>
          <p className="text-xs text-thb-text-secondary">Matched</p>
        </div>
        <div className="thb-card p-4">
          <p className="text-lg font-bold text-amber-600">{unmatchedCount}</p>
          <p className="text-xs text-thb-text-secondary">Unmatched</p>
        </div>
        <div className="thb-card p-4">
          <p className="text-lg font-bold text-green-600">{bankLines.length}</p>
          <p className="text-xs text-thb-text-secondary">Total Lines</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <select disabled className="px-3 py-2 rounded-lg border border-slate-200 text-sm opacity-60 cursor-not-allowed">
          <option>No bank accounts configured yet</option>
        </select>
        <div className="relative flex-1 max-w-xs">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input type="text" placeholder="Search transactions..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/20" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="thb-card p-5">
          <h3 className="text-sm font-semibold text-thb-text-primary mb-4">Bank Statement Lines</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="text-left py-2 px-2 font-semibold text-thb-text-secondary">Date</th>
                <th className="text-left py-2 px-2 font-semibold text-thb-text-secondary">Description</th>
                <th className="text-right py-2 px-2 font-semibold text-thb-text-secondary">Amount</th>
                <th className="text-center py-2 px-2 font-semibold text-thb-text-secondary">Status</th>
                <th className="text-center py-2 px-2 font-semibold text-thb-text-secondary">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={5} className="px-2 py-12 text-center">
                  <FiRefreshCw className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
                  <p className="text-thb-text-secondary font-medium">
                    No bank statement lines yet — this module has no accounting backend configured yet
                  </p>
                  <p className="text-sm text-thb-text-muted mt-1">
                    Connect an accounting integration under Settings to get started
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="thb-card p-5">
          <h3 className="text-sm font-semibold text-thb-text-primary mb-4">Book Entries</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="text-left py-2 px-2 font-semibold text-thb-text-secondary">Date</th>
                <th className="text-left py-2 px-2 font-semibold text-thb-text-secondary">Description</th>
                <th className="text-right py-2 px-2 font-semibold text-thb-text-secondary">Amount</th>
                <th className="text-center py-2 px-2 font-semibold text-thb-text-secondary">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={4} className="px-2 py-12 text-center">
                  <FiFileText className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
                  <p className="text-thb-text-secondary font-medium">
                    No book entries yet — this module has no accounting backend configured yet
                  </p>
                  <p className="text-sm text-thb-text-muted mt-1">
                    Connect an accounting integration under Settings to get started
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
