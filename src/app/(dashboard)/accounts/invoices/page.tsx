'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  FiFileText, FiSearch, FiPlus, FiCreditCard,
} from 'react-icons/fi';

/* W2B-ACCOUNTS — honesty fix: the Accounts module has no accounting backend,
   so there are no accounts-receivable records here. The fabricated ₹ stat row
   and empty demo invoice table were removed; the table keeps its headers with
   zero rows + an empty-state row. Real client invoices DO exist — they are
   managed by the invoicing engine at /invoices, and the empty state says so. */

export default function AccountsInvoicesPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-thb-text-primary">Invoices (Accounts Receivable)</h1>
          <p className="text-sm text-thb-text-secondary mt-1">Manage customer invoices and payments</p>
        </div>
        <Link
          href="/invoices"
          className="flex items-center gap-2 px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded-lg text-sm font-medium transition-colors"
        >
          <FiPlus className="w-4 h-4" /> Go to Invoices
        </Link>
      </div>

      {/* Honest empty state — replaces the fabricated ₹ stat cards */}
      <div className="thb-card p-6 text-center">
        <FiCreditCard className="w-10 h-10 text-thb-text-muted mx-auto mb-3" />
        <p className="text-thb-text-secondary font-medium">
          No accounts-receivable ledger yet — this module has no accounting backend configured yet
        </p>
        <p className="text-sm text-thb-text-muted mt-1">
          Client invoices are managed by the invoicing engine —{' '}
          <Link href="/invoices" className="text-green-600 hover:text-green-700 font-medium underline">open the Invoices module</Link>
        </p>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-xs">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input type="text" placeholder="Search invoices..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/20" />
        </div>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-200 text-sm">
          <option value="all">All Status</option>
          <option value="Draft">Draft</option>
          <option value="Sent">Sent</option>
          <option value="Paid">Paid</option>
          <option value="Overdue">Overdue</option>
        </select>
      </div>

      <div className="thb-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Invoice #</th>
              <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Client</th>
              <th className="text-right py-3 px-4 font-semibold text-thb-text-secondary">Amount</th>
              <th className="text-left py-3 px-4 font-semibold text-thb-text-secondary">Date</th>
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
                  No invoices in this ledger yet — this module has no accounting backend configured yet
                </p>
                <p className="text-sm text-thb-text-muted mt-1">
                  Client invoices live in the <Link href="/invoices" className="text-green-600 hover:text-green-700 font-medium underline">Invoices module</Link>
                </p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
