'use client';
/* =========================================================================
 * PageBanner — the gradient hero used on every Meetings screen, identical
 * to the dashboard banner of the approved prototype.
 * ======================================================================= */
import React from 'react';
import { CalendarPlus } from 'lucide-react';

/* decorative right-side illustration, same family as the prototype art */
function BannerArt() {
  return (
    <svg className="banner-art" viewBox="0 0 1128 92" preserveAspectRatio="none" aria-hidden="true">
      <g>
        {/* ── video-call window: speaker tile + 4 participant tiles + call bar ── */}
        <rect x="598" y="6" width="172" height="80" rx="12" fill="rgba(255,255,255,.22)" />
        <rect x="606" y="13" width="156" height="50" rx="9" fill="#ffffff" />
        <circle cx="628" cy="33" r="12" fill="#8b5cf6" />
        <circle cx="657" cy="33" r="9" fill="#ec4899" />
        <circle cx="680" cy="33" r="9" fill="#0ea5e9" />
        <circle cx="703" cy="33" r="9" fill="#22c55e" />
        <circle cx="726" cy="33" r="9" fill="#f59e0b" />
        <rect x="612" y="53" width="144" height="5" rx="2.5" fill="#334155" opacity=".12" />
        <rect x="612" y="53" width="92" height="5" rx="2.5" fill="#4f6bf5" />
        <circle cx="768" cy="55.5" r="3" fill="#22c55e" />
        <rect x="615" y="61" width="30" height="4" rx="2" fill="#334155" opacity=".18" />

        {/* ── person seen from behind, on the call at their laptop ── */}
        <circle cx="806" cy="25" r="8.5" fill="#3b2f4a" />
        <path d="M790 45c0-9.5 7-14 16-14s16 4.5 16 14z" fill="#e3b23c" />
        <rect x="792" y="49" width="32" height="20" rx="5" fill="rgba(255,255,255,.5)" />
        <rect x="792" y="49" width="32" height="11" rx="5" fill="rgba(255,255,255,.85)" />

        {/* ── desk clock ── */}
        <circle cx="856" cy="28" r="13" fill="rgba(255,255,255,.95)" />
        <path d="M856 21v7l5 3" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" fill="none" />
        <rect x="845" y="44" width="22" height="4" rx="2" fill="rgba(255,255,255,.5)" />

        {/* ── potted plant ── */}
        <path d="M878 46c-9-4-12-12-8-18 5 2 8 10 8 18z" fill="rgba(45,212,191,.5)" />
        <path d="M886 44c-7-8-8-17-2-21 6 4 7 13 2 21z" fill="rgba(45,212,191,.85)" />
        <path d="M899 46c8-7 10-16 5-21-6 3-8 12-5 21z" fill="rgba(45,212,191,.6)" />
        <path d="M876 46h24l-3 20h-18z" fill="rgba(167,139,250,.9)" />

        {/* ── light spots ── */}
        <circle cx="560" cy="24" r="3.5" fill="rgba(255,255,255,.5)" />
        <circle cx="582" cy="60" r="2.5" fill="rgba(255,255,255,.35)" />
        <circle cx="540" cy="70" r="2" fill="rgba(255,255,255,.3)" />
        <circle cx="772" cy="9" r="2.6" fill="rgba(255,255,255,.4)" />
        <circle cx="933" cy="14" r="3" fill="rgba(255,255,255,.45)" />
        <circle cx="1063" cy="82" r="2.5" fill="rgba(255,255,255,.4)" />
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
