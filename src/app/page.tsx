'use client';
/* =========================================================================
 * / — Main HRMS Dashboard (the shell around the module prototypes).
 * The 3Boxes HRMS logo in the sidebar/topbar links here.
 * ======================================================================= */
import React from 'react';
import Link from 'next/link';
import { Users, UserPlus, CalendarClock, Wallet, FileStack, ClipboardList, Boxes, ArrowRight, CalendarDays } from 'lucide-react';
import { useApp } from '@/components/DataProvider';
import { getKpis } from '@/lib/store';
import { addDaysISO, todayYMD } from '@/lib/utils';
import PageBanner from '@/components/PageBanner';

const MODULES = [
  { label: 'Employee Management', icon: <Users size={16} />, cls: 'blue', note: 'Directory, profiles, lifecycle' },
  { label: 'Recruitment', icon: <UserPlus size={16} />, cls: 'purple', note: 'Jobs, pipeline, offers' },
  { label: 'Attendance & Shifts', icon: <ClipboardList size={16} />, cls: 'orange', note: 'Punches, rosters, leaves' },
  { label: 'Payroll', icon: <Wallet size={16} />, cls: 'green', note: 'Runs, slips, statutory' },
  { label: 'Performance', icon: <FileStack size={16} />, cls: 'blue', note: 'Goals, reviews, 1:1s' },
  { label: 'Meetings', icon: <CalendarDays size={16} />, cls: 'purple', note: 'Dashboard, rooms, minutes', href: '/meetings', live: true },
  { label: 'Helpdesk', icon: <Boxes size={16} />, cls: 'orange', note: 'Tickets, SLAs, assets' },
  { label: 'Reports & Analytics', icon: <FileStack size={16} />, cls: 'green', note: 'Insights, exports, audit' },
];

export default function Home() {
  const { db, toast } = useApp();
  const k = db ? getKpis(db) : null;

  return (
    <div className="content">
      <PageBanner
        icon={<CalendarDays size={22} />}
        title={`Welcome back, ${db ? 'Tenant Admin' : ''}`}
        subtitle="Your workspace at a glance — jump into the Meetings module below."
        buttonLabel="Open Meetings"
        onButtonClick={() => (window.location.href = '/meetings')}
      />

      <section className="kpis">
        <div className="kpi">
          <div className="kpi-row">
            <span className="tile blue"><CalendarDays size={20} /></span>
            <div className="kpi-main">
              <div className="kpi-top"><span className="kpi-num">{k?.upcoming ?? '–'}</span><span className="kpi-delta">live</span></div>
              <div className="kpi-label">Upcoming Meetings</div>
            </div>
          </div>
          <div className="kpi-foot"><span style={{ fontSize: 9.5, color: 'var(--faint)' }}>Next 30 days</span></div>
        </div>
        <div className="kpi">
          <div className="kpi-row">
            <span className="tile green"><CalendarClock size={20} /></span>
            <div className="kpi-main">
              <div className="kpi-top"><span className="kpi-num">{k?.completed ?? '–'}</span></div>
              <div className="kpi-label">Completed Meetings</div>
            </div>
          </div>
          <div className="kpi-foot"><span style={{ fontSize: 9.5, color: 'var(--faint)' }}>This workspace</span></div>
        </div>
        <div className="kpi">
          <div className="kpi-row">
            <span className="tile purple"><Users size={20} /></span>
            <div className="kpi-main">
              <div className="kpi-top"><span className="kpi-num">{db?.employees.length ?? '–'}</span></div>
              <div className="kpi-label">Employees</div>
            </div>
          </div>
          <div className="kpi-foot"><span style={{ fontSize: 9.5, color: 'var(--faint)' }}>Demo tenant</span></div>
        </div>
        <div className="kpi">
          <div className="kpi-row">
            <span className="tile orange"><ClipboardList size={20} /></span>
            <div className="kpi-main">
              <div className="kpi-top"><span className="kpi-num">{k?.pendingActions ?? '–'}</span></div>
              <div className="kpi-label">Pending Actions</div>
            </div>
          </div>
          <div className="kpi-foot"><span style={{ fontSize: 9.5, color: 'var(--faint)' }}>Meeting follow-ups</span></div>
        </div>
      </section>

      <div className="card" style={{ padding: 16 }}>
        <div className="card-head" style={{ padding: '0 0 12px', borderBottom: '1px solid #f0f3f8' }}>
          <span className="tile sm purple"><Boxes size={13} /></span>
          <h3 style={{ fontSize: 13 }}>Modules</h3>
          <span className="spacer" />
          <span className="hint">Meetings is the module under review in this prototype</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(215px,1fr))', gap: 11, marginTop: 12 }}>
          {MODULES.map((m) => (
            <button
              key={m.label}
              onClick={() => (m.href ? undefined : toast('This module is outside the scope of the Meetings prototype.', 'info'))}
              style={{
                display: 'flex', flexDirection: 'column', gap: 9, textAlign: 'left', padding: 14,
                borderRadius: 12, border: m.live ? '1.5px solid var(--purple)' : '1px solid var(--border)',
                background: m.live ? 'var(--purple-soft)' : '#fff', cursor: 'pointer',
              }}
            >
              <span className={`tile ${m.cls}`} style={{ width: 34, height: 34 }}>
                {m.icon}
              </span>
              <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--ink)' }}>{m.label}</span>
              <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>{m.note}</span>
              {m.live ? (
                <Link href={m.href} className="link" style={{ fontSize: 11 }}>
                  Open module <ArrowRight size={11} />
                </Link>
              ) : (
                <span style={{ fontSize: 10, color: 'var(--faint)', fontWeight: 700 }}>FULL PRODUCT</span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
