'use client';

import { useState } from 'react';
import {
  FiFileText, FiSearch, FiDollarSign, FiPlus,
} from 'react-icons/fi';

/* W2B-ACCOUNTS — honesty fix: no bills backend exists (no /api/accounts, no
   vendor-bill store). The fabricated ₹ stat row and demo bill table were
   removed; the table keeps its headers with zero rows + an empty-state row.
   The "New Bill" modal was pure theater (nothing was ever saved) — the button
   now honestly says there is no backend. */

export default function AccountsBillsPage() {
  const [searchTerm, setSearchTerm] = useState('');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-thb-text-primary">Bills (Accounts Payable)</h1>
          <p className="text-sm text-thb-text-secondary mt-1">Manage vendor bills and payments</p>
        </div>
        <button
          disabled
          title="No accounting backend configured yet — bills cannot be created here"
          className="flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg text-sm font-medium opacity-60 cursor-not-allowed"
        >
          <FiPlus className="w-4 h-4" /> New Bill
        </button>
      </div>

      {/* Honest empty state — replaces the fabricated ₹ stat cards */}
      <div className="thb-card p-6 text-center">
        <FiDollarSign className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
        <p className="text-thb-text-secondary font-medium">
          No bills yet — this module has no accounting backend configured yet
        </p>
        <p className="text-sm text-thb-text-muted mt-1">
          Connect an accounting integration under Settings to get started
        </p>
      </div>

      <div className="relative max-w-xs">
        <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input type="text" placeholder="Search bills..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/20" />
      </div>

      <div className="thb-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Bill #</th>
              <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Vendor</th>
              <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Category</th>
              <th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Amount</th>
              <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Due Date</th>
              <th className="text-center py-3 px-4 font-semibold text-thb-text-secondary">Status</th>
              <th className="text-center py-3 px-4 font-semibold text-thb-text-secondary">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={7} className="px-4 py-12 text-center">
                <FiFileText className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
                <p className="text-thb-text-secondary font-medium">
                  No bills yet — this module has no accounting backend configured yet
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
  );
}
