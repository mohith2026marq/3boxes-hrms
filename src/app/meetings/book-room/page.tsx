'use client';
/* =========================================================================
 * /meetings/book-room — Book Meeting Room: filter panel, live room grid,
 * booking form with overlap prevention, existing reservations w/ edit
 * and cancel.
 * ======================================================================= */
import React, { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DoorOpen, Filter, CalendarDays, Clock, Users, Check, X, RotateCcw, LayoutGrid, List, Info, Pencil, Trash2, ChevronRight, Plus } from 'lucide-react';
import { useApp } from '@/components/meetings/DataProvider';
import type { Room, RoomInput } from '@/lib/meetings/types';
import PageBanner from '@/components/meetings/PageBanner';
import { RoomFormModal, RoomDeleteModal } from '@/components/meetings/RoomManageModal';
import { fmtDate, fmtRange, fmtTime, roomConflict, toMin, fromMin, todayYMD } from '@/lib/meetings/utils';

const FEATURES = ['Projector', 'Video Conferencing', 'Whiteboard', 'Air Conditioning'];
const ROOM_ADMIN_ROLES = ['super_admin', 'tenant_admin', 'admin', 'hr_admin', 'company_hr_admin'];
const TIME_OPTIONS = (() => {
  const out: string[] = [];
  for (let h = 0; h < 24; h++) for (const m of [0, 30]) out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  return out;
})();
const DURATIONS = [30, 60, 90, 120, 180];
const PURPOSES = ['Team Discussion', 'Client Presentation', 'Interview', 'Workshop', 'Training', 'Brainstorming', 'Review'];

export default function BookMeetingRoomPage() {
  return (
    <React.Suspense fallback={<div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>}>
      <BookMeetingRoom />
    </React.Suspense>
  );
}

function BookMeetingRoom() {
  const { db, actions, role, mode } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const preRoom = params.get('roomId');

  const [fltDate, setFltDate] = useState(todayYMD());
  const [fltStart, setFltStart] = useState('10:00');
  const [fltEnd, setFltEnd] = useState('12:00');
  const [fltCap, setFltCap] = useState('0');
  const [fltFeats, setFltFeats] = useState<string[]>([]);
  const [grid, setGrid] = useState(true);

  /* Admin room management (Issue 2): Add / Edit / Delete dialogs. */
  const canManageRooms = mode === 'local' || ROOM_ADMIN_ROLES.includes(role || '');
  const [roomModal, setRoomModal] = useState<{ room: Room | null } | null>(null); // { room: null } → Add
  const [deleteTarget, setDeleteTarget] = useState<Room | null>(null);

  const [selRoom, setSelRoom] = useState<string | null>(null);
  const [bkDate, setBkDate] = useState(todayYMD());
  const [bkStart, setBkStart] = useState('10:00');
  const [bkDur, setBkDur] = useState(60);
  const [bkPurpose, setBkPurpose] = useState('Team Discussion');
  const [bkInvite, setBkInvite] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);

  React.useEffect(() => {
    if (preRoom && db) setSelRoom(preRoom);
  }, [preRoom, db]);

  const filteredRooms = useMemo(() => {
    if (!db) return [];
    let arr: Room[] = db.rooms;
    if (Number(fltCap) > 0) arr = arr.filter((r) => r.capacity >= Number(fltCap));
    if (fltFeats.length) arr = arr.filter((r) => fltFeats.every((f) => r.facilities.includes(f)));
    return arr;
  }, [db, fltCap, fltFeats]);

  const slot = { date: fltDate, startTime: fltStart, endTime: fltEnd };
  const roomState = (r: Room) => (db ? roomConflict(r.id, slot, db.meetings, db.bookings) : null);
  const selRoomObj = db?.rooms.find((r) => r.id === selRoom);
  const endBk = fromMin(toMin(bkStart) + bkDur);

  const bookingsOnDate = useMemo(() => {
    if (!db) return [];
    return db.bookings
      .filter((b) => b.date === fltDate)
      .map((b) => ({ b, room: db.rooms.find((r) => r.id === b.roomId), who: db.employees.find((e) => e.id === b.bookedById) }))
      .sort((a, b) => a.b.startTime.localeCompare(b.b.startTime));
  }, [db, fltDate]);

  const confirm = async () => {
    if (!selRoom) return;
    const input = {
      roomId: selRoom,
      date: bkDate,
      startTime: bkStart,
      endTime: endBk,
      purpose: bkPurpose,
      sendInvite: bkInvite,
      bookedById: db!.currentUserId,
    };
    if (editing) {
      const ok = await actions.updateBooking(editing, input);
      if (ok) {
        setEditing(null);
        setSelRoom(null);
      }
    } else {
      const ok = await actions.createBooking(input);
      if (ok) setSelRoom(null);
    }
  };

  const saveRoom = async (input: RoomInput): Promise<boolean> => {
    if (!roomModal || !roomModal.room) {
      const created = await actions.createRoom(input);
      return !!created;
    }
    const updated = await actions.updateRoom(roomModal.room.id, input);
    return !!updated;
  };

  const removeRoom = async (): Promise<boolean> => {
    if (!deleteTarget) return false;
    const removed = await actions.deleteRoom(deleteTarget.id);
    return removed === 'deleted' || removed === 'retired';
  };

  if (!db) return <div className="content"><div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>Loading…</div></div>;

  return (
    <div className="content">
      <PageBanner icon={<DoorOpen size={22} />} title="Book Meeting Room" subtitle="Find and book the perfect room for your meeting." />

      {/* row 1: filters + rooms */}
      <div className="br-row1">
        {/* -------- Filters panel -------- */}
        <div className="card" style={{ padding: 14 }}>
          <div className="card-head" style={{ padding: '0 0 10px', borderBottom: '1px solid #f0f3f8' }}>
            <span className="tile sm purple">
              <Filter size={13} />
            </span>
            <h3>Filters</h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11, marginTop: 11 }}>
            <div className="field">
              <label>Date</label>
              <div className="inp">
                <CalendarDays size={14} />
                <input type="date" value={fltDate} onChange={(e) => { setFltDate(e.target.value); setBkDate(e.target.value); }} />
              </div>
            </div>
            <div className="field">
              <label>Time</label>
              <div className="inp">
                <Clock size={14} />
                <select value={fltStart} onChange={(e) => setFltStart(e.target.value)}>
                  {TIME_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {fmtTime(t)}
                    </option>
                  ))}
                </select>
                <span style={{ color: 'var(--faint)' }}>–</span>
                <select value={fltEnd} onChange={(e) => setFltEnd(e.target.value)}>
                  {TIME_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {fmtTime(t)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>Capacity</label>
              <div className="inp">
                <Users size={14} />
                <select value={fltCap} onChange={(e) => setFltCap(e.target.value)}>
                  <option value="0">Any</option>
                  <option value="6">6+ seats</option>
                  <option value="8">8+ seats</option>
                  <option value="12">12+ seats</option>
                  <option value="20">20+ seats</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label>Features</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {FEATURES.map((f) => (
                  <label key={f} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, cursor: 'pointer', userSelect: 'none' }}>
                    <input
                      type="checkbox"
                      checked={fltFeats.includes(f)}
                      onChange={(e) => setFltFeats((prev) => (e.target.checked ? [...prev, f] : prev.filter((x) => x !== f)))}
                    />
                    {f}
                  </label>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn ghost sm"
                onClick={() => {
                  setFltCap('0');
                  setFltFeats([]);
                }}
              >
                <RotateCcw size={12} /> Reset
              </button>
              <span className="hint" style={{ marginLeft: 'auto', alignSelf: 'center' }}>
                Live — filters apply instantly
              </span>
            </div>
          </div>
        </div>

        {/* -------- Room list -------- */}
        <div className="card" style={{ padding: 13 }}>
          <div className="card-head" style={{ padding: '0 0 11px', borderBottom: '1px solid #f0f3f8' }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#22c55e', display: 'inline-block' }} />
            <h3>
              Available Meeting Rooms ({filteredRooms.length})
            </h3>
            {canManageRooms && (
              <button className="btn primary sm" style={{ marginLeft: 10 }} onClick={() => setRoomModal({ room: null })}>
                <Plus size={12} /> Add Meeting Room
              </button>
            )}
            <span className="spacer" />
            <div className="seg violet">
              <button className={grid ? 'on' : ''} onClick={() => setGrid(true)}>
                <LayoutGrid size={11} /> Grid
              </button>
              <button className={!grid ? 'on' : ''} onClick={() => setGrid(false)}>
                <List size={11} /> List
              </button>
            </div>
          </div>

          <div style={{ display: grid ? 'grid' : 'flex', gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))', flexDirection: grid ? undefined : 'column', gap: 14, marginTop: 12, alignItems: 'stretch' }}>
            {filteredRooms.map((r) => {
              const busy = roomState(r);
              const selected = selRoom === r.id;
              return (
                <div
                  key={r.id}
                  style={{
                    border: selected ? '1.5px solid var(--blue)' : '1px solid var(--border)',
                    borderRadius: 12,
                    overflow: 'hidden',
                    background: '#fff',
                    boxShadow: 'var(--shadow)',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <div style={{ position: 'relative', flex: 'none' }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.image} alt={r.name} style={{ width: '100%', height: 130, objectFit: 'cover', display: 'block' }} />
                    <span
                      className="bdg"
                      style={{
                        position: 'absolute', top: 8, right: 8, background: '#fff',
                        color: busy ? '#ea8b0b' : 'var(--green-deep)',
                        display: 'flex', alignItems: 'center', gap: 4,
                      }}
                    >
                      <i style={{ width: 6, height: 6, borderRadius: '50%', background: busy ? '#f59e0b' : '#22c55e', display: 'inline-block' }} />
                      {busy ? 'Currently Booked' : 'Available'}
                    </span>
                  </div>
                  <div style={{ padding: 12, display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 800 }}>{r.name}</div>
                    <div style={{ margin: '7px 0', fontSize: 11, color: 'var(--muted)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Users size={12} /> {r.capacity} seats
                      </span>
                      {r.facilities.slice(0, 2).map((fac) => (
                        <span key={fac} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Check size={11} /> {fac}
                        </span>
                      ))}
                    </div>
                    <div style={{ background: '#f6f7f9', borderRadius: 9, padding: '7px 9px', fontSize: 10.5, color: 'var(--muted)', minHeight: 34, display: 'flex', alignItems: 'center' }}>{r.description}</div>
                    {canManageRooms && (
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 8 }}>
                        <button className="btn ghost sm" title={`Edit ${r.name}`} onClick={() => setRoomModal({ room: r })}>
                          <Pencil size={11} /> Edit
                        </button>
                        <button className="btn danger sm" title={`Delete ${r.name}`} onClick={() => setDeleteTarget(r)}>
                          <Trash2 size={11} /> Delete
                        </button>
                      </div>
                    )}
                    <button
                      className={busy ? 'btn ghost' : 'btn primary'}
                      style={{ width: '100%', marginTop: 'auto', height: 38, paddingTop: 0, paddingBottom: 0 }}
                      disabled={!!busy}
                      onClick={() => {
                        setSelRoom(r.id);
                        setEditing(null);
                        setBkDate(fltDate);
                        setBkStart(fltStart);
                      }}
                    >
                      <CalendarDays size={13} /> {busy ? 'Currently Booked' : 'Book Now'}
                    </button>
                  </div>
                </div>
              );
            })}
            {filteredRooms.length === 0 && <div className="empty">No rooms match these filters — relax them or add a room.</div>}
          </div>
        </div>
      </div>

      {/* row 2: booking details + summary */}
      <div className="br-row2">
        <div className="card" style={{ padding: 14 }}>
          <div className="card-head" style={{ padding: '0 0 10px', borderBottom: '1px solid #f0f3f8' }}>
            <span className="tile sm purple">
              <CalendarDays size={13} />
            </span>
            <h3>Booking Details {editing ? '— editing an existing reservation' : ''}</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 11, marginTop: 11 }}>
            <div className="field">
              <label>
                Room <span className="req">*</span>
              </label>
              <div className="inp">
                <DoorOpen size={14} />
                <select value={selRoom ?? ''} onChange={(e) => setSelRoom(e.target.value || null)}>
                  <option value="">— Select a room —</option>
                  {db.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>
                Date <span className="req">*</span>
              </label>
              <div className="inp">
                <CalendarDays size={14} />
                <input type="date" value={bkDate} min={todayYMD()} onChange={(e) => setBkDate(e.target.value)} />
              </div>
            </div>
            <div className="field">
              <label>
                Start Time <span className="req">*</span>
              </label>
              <div className="inp">
                <Clock size={14} />
                <select value={bkStart} onChange={(e) => setBkStart(e.target.value)}>
                  {TIME_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {fmtTime(t)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>
                Duration <span className="req">*</span>
              </label>
              <div className="inp">
                <Clock size={14} />
                <select value={bkDur} onChange={(e) => setBkDur(Number(e.target.value))}>
                  {DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      {d < 60 ? `${d} min` : d === 60 ? '1 Hour' : `${Math.floor(d / 60)} hr ${d % 60 ? (d % 60) + ' min' : ''}`.trim()}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>
                Purpose <span className="req">*</span>
              </label>
              <div className="inp">
                <Info size={14} />
                <select value={bkPurpose} onChange={(e) => setBkPurpose(e.target.value)}>
                  {PURPOSES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, marginTop: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={bkInvite} onChange={(e) => setBkInvite(e.target.checked)} />
            Send meeting invitation to attendees
          </label>
          <span className="hint" style={{ display: 'block', marginLeft: 24, fontSize: 10.5 }}>
            The invitation preference is saved with the booking. External calendar/email delivery (Google / Outlook / SMTP sync) is not yet configured for this workspace — enable it under Settings → Integrations.
          </span>
          <div style={{ display: 'flex', gap: 10, marginTop: 14, alignItems: 'center' }}>
            <button className="btn primary" onClick={confirm} disabled={!selRoom}>
              <Check size={13} /> {editing ? 'Update Booking' : 'Confirm Booking'}
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                setSelRoom(null);
                setEditing(null);
                setBkPurpose('Team Discussion');
              }}
            >
              <X size={13} /> Cancel
            </button>
            <span className="hint" style={{ marginLeft: 'auto' }}>
              Overlapping reservations for the same room are blocked automatically.
            </span>
          </div>
        </div>

        <div className="card" style={{ padding: 14 }}>
          <div className="card-head" style={{ padding: '0 0 10px', borderBottom: '1px solid #f0f3f8' }}>
            <span className="tile sm blue">
              <Info size={13} />
            </span>
            <h3>Booking Summary</h3>
          </div>
          {selRoomObj ? (
            <div style={{ display: 'flex', gap: 11, marginTop: 11 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={selRoomObj.image} alt={selRoomObj.name} style={{ width: 110, height: 88, objectFit: 'cover', borderRadius: 10 }} />
              <div style={{ fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                <b style={{ fontSize: 12.5 }}>{selRoomObj.name}</b>
                <span style={{ color: 'var(--muted)' }}>
                  {fmtDate(bkDate)} · {fmtRange(bkStart, endBk)}
                </span>
                <span style={{ color: 'var(--muted)' }}>{bkPurpose}</span>
                <span style={{ color: 'var(--muted)' }}>{selRoomObj.capacity} seats · {selRoomObj.facilities.slice(0, 2).join(', ')}</span>
              </div>
            </div>
          ) : (
            <div className="hint" style={{ marginTop: 11 }}>Select an available room to see the booking summary.</div>
          )}
          <div style={{ background: '#eef2ff', borderRadius: 10, padding: '9px 11px', fontSize: 11, color: '#4f46e5', marginTop: 12, display: 'flex', gap: 8 }}>
            <Info size={13} style={{ flex: 'none', marginTop: 1 }} />
            {bkInvite ? 'Invitation preference saved on the booking — external calendar sync not yet configured.' : 'No calendar invite will be sent for this booking.'}
          </div>
        </div>
      </div>

      {/* existing reservations on the filter date */}
      <div className="card">
        <div className="card-head">
          <span className="tile sm orange">
            <Clock size={13} />
          </span>
          <h3>Existing Reservations — {fmtDate(fltDate)}</h3>
          <span className="spacer" />
          <button className="link" onClick={() => router.push('/meetings/rooms')}>
            All rooms & booking history <ChevronRight size={10} />
          </button>
        </div>
        {bookingsOnDate.length === 0 ? (
          <div className="empty">No reservations on this date — every room is free.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 13 }}>
            {bookingsOnDate.map(({ b, room, who }) => (
              <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 11, border: '1px solid var(--border)', borderRadius: 10, padding: '9px 12px' }}>
                <span className="tile sm purple" style={{ width: 28, height: 28 }}>
                  <DoorOpen size={14} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>
                    {room?.name} — {b.purpose}
                  </div>
                  <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                    {fmtRange(b.startTime, b.endTime)} · booked by {who?.name}
                    {b.meetingId && ' · linked to a meeting'}
                  </div>
                </div>
                <button
                  className="btn ghost sm"
                  onClick={() => {
                    setEditing(b.id);
                    setSelRoom(b.roomId);
                    setBkDate(b.date);
                    setBkStart(b.startTime);
                    setBkDur(toMin(b.endTime) - toMin(b.startTime));
                    setBkPurpose(b.purpose);
                    setBkInvite(b.sendInvite);
                  }}
                >
                  <Pencil size={12} /> Edit
                </button>
                <button className="btn danger sm" onClick={() => actions.cancelBooking(b.id)}>
                  <Trash2 size={12} /> Cancel
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Issue 2 — admin room management dialogs (add / edit / delete) */}
      {roomModal && <RoomFormModal key={roomModal.room?.id ?? 'add'} room={roomModal.room} onClose={() => setRoomModal(null)} onSave={saveRoom} />}
      {deleteTarget && <RoomDeleteModal room={deleteTarget} onClose={() => setDeleteTarget(null)} onConfirm={removeRoom} />}
    </div>
  );
}
