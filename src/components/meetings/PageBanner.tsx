'use client';
/* =========================================================================
 * PageBanner — the gradient hero used on every Meetings screen, identical
 * to the dashboard banner of the approved prototype.
 * ======================================================================= */
import React from 'react';
import { CalendarPlus } from 'lucide-react';

/* decorative right-side illustration — matches the approved reference art:
 * a white participants card (4 avatar dots + gray underline) on a soft
 * purple-tinted backdrop, a solid white spotlight circle with ring, rounded
 * pedestal + blob shapes, and scattered translucent dots. */
function BannerArt() {
  return (
    <svg className="banner-art" viewBox="0 0 1128 92" preserveAspectRatio="none" aria-hidden="true">
      <g>
        {/* ── participants card: 4 avatar dots + gray underline bar ── */}
        <rect x="598" y="6" width="172" height="80" rx="12" fill="rgba(255,255,255,.20)" />
        <rect x="606" y="13" width="156" height="50" rx="9" fill="#ffffff" />
        <circle cx="628" cy="33" r="12" fill="#8b5cf6" />
        <circle cx="655" cy="33" r="10" fill="#22c55e" />
        <circle cx="680" cy="33" r="10" fill="#0ea5e9" />
        <circle cx="705" cy="33" r="10" fill="#f59e0b" />
        <rect x="612" y="53" width="144" height="5" rx="2.5" fill="#334155" opacity=".12" />

        {/* ── spotlight: solid white circle with ring ── */}
        <circle cx="858" cy="21" r="13" fill="rgba(255,255,255,.95)" />
        <circle cx="858" cy="21" r="20" fill="none" stroke="rgba(255,255,255,.38)" strokeWidth="2" />

        {/* ── rounded pedestal + small blob beneath ── */}
        <path d="M840 48q2-8 9-8h18q7 0 9 8l3.5 12q1.5 7-6 7h-31q-7.5 0-6-7z" fill="rgba(255,255,255,.32)" />
        <ellipse cx="858" cy="74" rx="9" ry="6.5" fill="rgba(255,255,255,.26)" />
        <ellipse cx="886" cy="66" rx="7" ry="6" fill="rgba(255,255,255,.30)" />

        {/* ── corner circle (cropped at banner edge) + scattered dots ── */}
        <circle cx="1063" cy="80" r="10" fill="rgba(255,255,255,.55)" />
        <circle cx="560" cy="24" r="3.5" fill="rgba(255,255,255,.5)" />
        <circle cx="582" cy="60" r="2.5" fill="rgba(255,255,255,.35)" />
        <circle cx="540" cy="70" r="2" fill="rgba(255,255,255,.3)" />
        <circle cx="772" cy="9" r="2.6" fill="rgba(255,255,255,.4)" />
        <circle cx="933" cy="14" r="3" fill="rgba(255,255,255,.45)" />
        <circle cx="1055" cy="30" r="2.5" fill="rgba(255,255,255,.4)" />
      </g>
    </svg>
  );
}

export default function PageBanner({
  icon,
  title,
  subtitle,
  buttonLabel,
  onButtonClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  buttonLabel?: string;
  onButtonClick?: () => void;
}) {
  return (
    <section className="banner">
      <div className="banner-icon">{icon}</div>
      <div className="banner-copy">
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {buttonLabel && (
        <button className="banner-btn" onClick={onButtonClick}>
          <CalendarPlus size={14} />
          {buttonLabel}
        </button>
      )}
      <BannerArt />
    </section>
  );
}
