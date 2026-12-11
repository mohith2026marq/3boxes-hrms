'use client';

import { FiShield, FiAlertTriangle } from 'react-icons/fi';

/* ================================================================
   Security Center – 3Boxes HRMS IT Admin
   W2B-ACCOUNTS / Fix 4 — honesty fix. There is no security monitoring
   backend in this product (no threat feed, no compliance scanner, no
   policy store — /api/assets?type=security returns an empty asset list
   because nothing is categorised "security"). The previous page fetched
   that endpoint, expected a fabricated "securityScore" object it never
   returned, and then rendered skeletons forever while dead demo-data
   code sat unused. It now shows the honest empty state. */

export default function SecurityCenterPage() {
  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-thb-text-primary">Security Center</h1>
        <p className="text-sm text-thb-text-secondary mt-1">Monitor threats, policies, and compliance status</p>
      </div>

      {/* Honest empty state */}
      <div className="thb-card p-8 text-center">
        <div className="w-14 h-14 rounded-2xl bg-slate-50 flex items-center justify-center mx-auto mb-4">
          <FiShield className="w-7 h-7 text-thb-text-muted" />
        </div>
        <p className="text-thb-text-secondary font-medium">
          No security monitoring data yet — this module has no security backend configured yet
        </p>
        <p className="text-sm text-thb-text-muted mt-1 max-w-md mx-auto">
          There is no threat feed, policy store, or compliance scanner connected, so no score,
          alerts, or compliance status are shown rather than guessed.
        </p>
      </div>

      {/* Placeholder structure — panels stay empty until a backend exists */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="thb-card p-4 md:p-6">
          <div className="flex items-center gap-2 mb-4">
            <FiAlertTriangle className="w-5 h-5 text-thb-text-muted" />
            <h3 className="font-semibold text-thb-text-primary">Active Threats &amp; Alerts</h3>
          </div>
          <p className="text-xs text-thb-text-muted">No threat data source connected.</p>
        </div>
        <div className="thb-card p-4 md:p-6">
          <div className="flex items-center gap-2 mb-4">
            <FiShield className="w-5 h-5 text-thb-text-muted" />
            <h3 className="font-semibold text-thb-text-primary">Security Policies</h3>
          </div>
          <p className="text-xs text-thb-text-muted">No policy store connected.</p>
        </div>
      </div>
    </div>
  );
}
