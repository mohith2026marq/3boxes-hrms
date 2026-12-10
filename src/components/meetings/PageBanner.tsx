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
        <rect x="600" y="7" width="150" height="78" rx="12" fill="rgba(255,255,255,.2)" />
        <rect x="609" y="15" width="132" height="48" rx="8" fill="#ffffff" />
        <circle cx="627" cy="39" r="10" fill="#8b5cf6" />
        <circle cx="653" cy="39" r="10" fill="#22c55e" />
        <circle cx="679" cy="39" r="10" fill="#0ea5e9" />
        <circle cx="705" cy="39" r="10" fill="#f59e0b" />
        <rect x="631" y="56" width="88" height="5" rx="2.5" fill="#334155" opacity=".5" />
        <rect x="615" y="64" width="34" height="4" rx="2" fill="#334155" opacity=".2" />
        <circle cx="800" cy="30" r="15" fill="rgba(255,255,255,.3)" />
        <circle cx="800" cy="23" r="6.5" fill="rgba(255,255,255,.95)" />
        <path d="M793 68c0-9.5 3.2-15 7-15s7 5.5 7 15z" fill="rgba(255,255,255,.7)" />
        <rect x="787" y="70" width="28" height="17" rx="5" fill="rgba(255,255,255,.4)" />
        <circle cx="848" cy="70" r="9" fill="rgba(255,255,255,.4)" />
        <path d="M848 91c0-11 4.5-16.5 9-16.5s9 5.5 9 16.5z" fill="rgba(255,255,255,.28)" />
        <circle cx="560" cy="24" r="3.5" fill="rgba(255,255,255,.5)" />
        <circle cx="582" cy="60" r="2.5" fill="rgba(255,255,255,.35)" />
        <circle cx="778" cy="10" r="2.6" fill="rgba(255,255,255,.4)" />
        <circle cx="1063" cy="82" r="2.5" fill="rgba(255,255,255,.4)" />
        <circle cx="540" cy="70" r="2" fill="rgba(255,255,255,.3)" />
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
