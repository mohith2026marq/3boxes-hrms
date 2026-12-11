'use client';
/* =========================================================================
 * /meetings/schedule — Schedule Meeting screen.
 * Form (shared MeetingForm) + right rail: Meeting Summary card and
 * Suggested Time Slots; validations + room conflict check on submit.
 * ======================================================================= */
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarPlus, CheckCircle2, Send, CalendarDays, ChevronRight, Sparkles } from 'lucide-react';
import { useApp } from '@/components/meetings/DataProvider';
import PageBanner from '@/components/meetings/PageBanner';
import MeetingForm, { emptyForm, toMeetingInput, validate, suggestedSlots, slotFree, endTimeOf, type FormState } from '@/components/meetings/MeetingForm';
import { fmtDate, fmtTime, fmtRange, todayYMD } from '@/lib/meetings/utils';

export default function ScheduleMeeting() {
  const { db, actions } = useApp();
  const router = useRouter();
  const currentUser = db?.employees.find((e) => e.id === db?.currentUserId);
  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [done, setDone] = useState<{ title: string; date: string; time: string } | null>(null);

  // form initialises after db hydrates
  const f: FormState =
    form ??
    (db && currentUser
      ? emptyForm(db.currentUserId, currentUser.department)
      : { title: '', date: '', startTime: '10:00', duration: 60, type: 'online' as const, meetingLink: '', description: '', notes: '', organizerId: '', participantIds: [], department: '', roomId: null, attachments: [] });

  if (!db || !currentUser) {
    return <div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>;
  }

  const slots = suggestedSlots(db);
  const free = slots.map((s) => slotFree(db, s.date, s.startTime, s.endTime));

  const submit = async () => {
    const errs = validate(f);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      return;
    }
    const input = toMeetingInput(f);
    const created = await actions.createMeeting(input);
    if (created) {
      setDone({ title: created.title, date: created.date, time: fmtRange(created.startTime, created.endTime) });
    }
  };

  if (done) {
    return (
      <div className="content">
        <PageBanner icon={<CalendarPlus size={22} />} title="Schedule Meeting" subtitle="Plan a meeting and invite your team members." />
        <div className="card" style={{ padding: 26, textAlign: 'center', maxWidth: 460, margin: '24px auto' }}>
          <span className="tile green" style={{ margin: '0 auto', marginBottom: 12 }}>
            <CheckCircle2 size={20} />
          </span>
          <h2 style={{ fontSize: 16, fontWeight: 800 }}>Meeting scheduled successfully</h2>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: '8px 0 4px' }}>
            “{done.title}” — {fmtDate(done.date)}, {done.time}
          </p>
          <p style={{ fontSize: 11, color: 'var(--muted)' }}>
            The KPIs, calendar, upcoming list and rooms availability were updated automatically.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 16 }}>
            <button className="btn primary" onClick={() => router.push('/meetings')}>
              Back to Dashboard
            </button>
            <button className="btn ghost" onClick={() => { setDone(null); setErrors({}); }}>
              Schedule Another
            </button>
            <button className="btn soft" onClick={() => router.push('/meetings/all')}>
              View All Meetings
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="content">
      <PageBanner icon={<CalendarPlus size={22} />} title="Schedule Meeting" subtitle="Plan a meeting and invite your team members." />

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 300px', gap: 14, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <MeetingForm value={f} onChange={setForm as (x: FormState) => void} db={db} errors={errors} />
          {/* bottom action bar */}
          <div className="card" style={{ padding: '13px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="btn ghost" onClick={() => router.push('/meetings')}>
              Cancel
            </button>
            <span className="hint" style={{ marginLeft: 'auto' }}>
              {f.participantIds.length} participants · {f.type === 'online' ? 'Online' : f.type === 'in-person' ? 'In Person' : 'Hybrid'}
              {f.roomId ? ` · ${db.rooms.find((r) => r.id === f.roomId)?.name}` : ''}
            </span>
            <button className="btn primary" onClick={submit}>
              <Send size={13} /> Schedule Meeting
            </button>
          </div>
        </div>

        {/* ---------- right rail ---------- */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card">
            <div className="card-head">
              <span className="tile sm purple">
                <Sparkles size={13} />
              </span>
              <h3>Meeting Summary</h3>
            </div>
            <div style={{ padding: '16px 14px', textAlign: 'center' }}>
              <span className="tile green" style={{ margin: '0 auto 10px', width: 52, height: 52, borderRadius: 14 }}>
                <CheckCircle2 size={24} />
              </span>
              <div style={{ fontSize: 13.5, fontWeight: 800 }}>Ready to schedule!</div>
              <p style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                Your meeting will be scheduled and all invitees will be notified.
              </p>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <span className="tile sm blue">
                <CalendarDays size={13} />
              </span>
              <h3>Suggested Time Slots</h3>
              <span className="spacer" />
              <button className="link" onClick={() => router.push('/meetings/all')}>
                View More <ChevronRight size={10} />
              </button>
            </div>
            <div style={{ padding: '12px 13px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {slots.map((s, i) => {
                const on = selectedSlot === i;
                return (
                  <button
                    key={i}
                    onClick={() => {
                      if (!free[i]) return;
                      setSelectedSlot(i);
                      setForm({ ...f, date: s.date, startTime: s.startTime, duration: 60 });
                    }}
                    style={{
                      borderRadius: 12,
                      border: on ? '1.5px solid var(--blue)' : '1px solid var(--border)',
                      background: on ? 'var(--blue-soft)' : '#fff',
                      padding: '10px 12px',
                      textAlign: 'center',
                      cursor: free[i] ? 'pointer' : 'not-allowed',
                      opacity: free[i] ? 1 : 0.55,
                      display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 11.5, fontWeight: 800 }}>{s.date === todayYMD() ? 'Today' : 'Tomorrow'}</div>
                      <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>{fmtRange(s.startTime, s.endTime)}</div>
                    </div>
                    {on ? (
                      <span className="bdg blue">Selected</span>
                    ) : free[i] ? (
                      <span className="bdg green">Free</span>
                    ) : (
                      <span className="bdg amber">Busy</span>
                    )}
                  </button>
                );
              })}
              <span className="hint" style={{ textAlign: 'center' }}>
                Slots check your own availability. Selecting one fills the form.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
