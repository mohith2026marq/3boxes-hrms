'use client';
/* =========================================================================
 * RoomManageModal — Add / Edit / Delete meeting room dialogs (admins).
 *
 * Issue 2 management surface, reused by the Book Meeting Room screen:
 *   • RoomFormModal   — the full room form (name, room number, floor,
 *                       building, capacity, description, facilities incl.
 *                       "other", availability, image upload with preview /
 *                       replace / remove) with required-field validation.
 *                       Prefilled from the existing room when editing.
 *   • RoomDeleteModal — confirmation before removal; explains the booking
 *                       protection (upcoming reservations block deletion).
 *
 * Images are read locally as data URLs (JPG/JPEG/PNG/WEBP, ≤ 2 MB) and
 * persisted through the existing MeetingRoom.image column — the same
 * storage scheme HRMS profile photos use. No picture → the professional
 * default room image (/rooms/default-room.png) shows instead.
 * ======================================================================= */
import React, { useRef, useState } from 'react';
import { DoorOpen, Building2, Layers, Hash, Users, AlignLeft, Plug, PowerCircle, Upload, X, Plus, Pencil, Trash2, ShieldAlert } from 'lucide-react';
import type { Room, RoomInput } from '@/lib/meetings/types';
import { Modal } from './ui';

const DEFAULT_ROOM_IMAGE = '/rooms/default-room.png';
const KNOWN_FACILITIES = ['Projector', 'Whiteboard', 'Video Conferencing', 'Television / Display', 'Air Conditioning', 'Wi-Fi'];
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

/** Parse a composed location ("Tower A · Floor 2 · Room 101") back into parts. */
function parseLocation(location?: string | null): { building: string; floor: string; roomNo: string } {
  const parts = String(location || '').split('·').map((p) => p.trim()).filter(Boolean);
  let building = '';
  let floor = '';
  let roomNo = '';
  for (const p of parts) {
    const floorMatch = /^Floor\s+(.+)$/i.exec(p);
    const roomMatch = /^Room\s+(.+)$/i.exec(p);
    if (floorMatch) floor = floorMatch[1];
    else if (roomMatch) roomNo = roomMatch[1];
    else if (!building) building = p;
  }
  return { building, floor, roomNo };
}

interface FormState {
  name: string;
  roomNo: string;
  floor: string;
  building: string;
  capacity: string;
  description: string;
  facilities: string[];
  otherFacilities: string;
  available: boolean;
  image: string; // '' → default picture
}

const emptyForm: FormState = {
  name: '', roomNo: '', floor: '', building: '', capacity: '',
  description: '', facilities: [], otherFacilities: '', available: true, image: '',
};

function formFromRoom(room: Room): FormState {
  const { building, floor, roomNo } = parseLocation(room.location);
  const others = room.facilities.filter((f) => !KNOWN_FACILITIES.includes(f));
  return {
    name: room.name,
    roomNo,
    floor,
    building,
    capacity: String(room.capacity),
    description: room.description || '',
    facilities: room.facilities.filter((f) => KNOWN_FACILITIES.includes(f)),
    otherFacilities: others.join(', '),
    available: room.isActive !== false,
    image: room.image && room.image !== DEFAULT_ROOM_IMAGE ? room.image : '',
  };
}

export function RoomFormModal({
  room,
  onClose,
  onSave,
}: {
  room: Room | null; // null → Add; room → Edit (prefilled)
  onClose: () => void;
  onSave: (input: RoomInput) => Promise<boolean>;
}) {
  const editing = !!room;
  // State initialises straight from the prop — the PARENT remounts this
  // component (key={room?.id ?? 'add'}) whenever a different room is opened,
  // so no reset effect is needed.
  const [form, setForm] = useState<FormState>(() => (room ? formFromRoom(room) : emptyForm));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  };

  const toggleFacility = (f: string) => {
    set('facilities', form.facilities.includes(f) ? form.facilities.filter((x) => x !== f) : [...form.facilities, f]);
  };

  /* ---- image upload: local file → data URL, validated type + size ---- */
  const onPickImage = (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setErrors((e) => ({ ...e, image: 'Unsupported file — choose a JPG, PNG or WEBP picture.' }));
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrors((e) => ({ ...e, image: 'Image is too large — choose one up to 2 MB.' }));
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      set('image', String(reader.result || ''));
      setErrors((e) => {
        const next = { ...e };
        delete next.image;
        return next;
      });
    };
    reader.onerror = () => setErrors((e) => ({ ...e, image: 'Could not read the selected file.' }));
    reader.readAsDataURL(file);
  };

  const previewSrc = form.image || DEFAULT_ROOM_IMAGE;

  const submit = async () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Room name is required.';
    const cap = Number(form.capacity);
    if (!form.capacity.trim() || !Number.isFinite(cap) || cap < 1) errs.capacity = 'Room capacity must be at least 1.';
    if (form.image && !/^data:image\/(?:png|jpe?g|webp);base64,/i.test(form.image)) {
      errs.image = 'Use the picker to upload a JPG, PNG or WEBP picture.';
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    // Compose the facilities list: known checkboxes + free-form "other".
    const others = form.otherFacilities
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    // Compose the location label from the three address parts.
    const parts = [form.building.trim(), form.floor.trim() ? `Floor ${form.floor.trim()}` : '', form.roomNo.trim() ? `Room ${form.roomNo.trim()}` : '']
      .filter(Boolean);
    const input: RoomInput = {
      name: form.name.trim(),
      capacity: Math.round(cap),
      facilities: [...form.facilities, ...others],
      image: form.image, // '' → server/store applies the default picture
      description: form.description.trim(),
      location: parts.length > 0 ? parts.join(' · ') : null,
      isActive: form.available,
    };
    setBusy(true);
    const ok = await onSave(input);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal
      wide
      title={editing ? 'Edit Meeting Room' : 'Add Meeting Room'}
      icon={<span className="tile sm purple"><DoorOpen size={13} /></span>}
      onClose={onClose}
      foot={
        <>
          <span className="hint" style={{ alignSelf: 'center' }}>
            {editing ? 'Changes apply immediately after saving.' : 'Fields marked * are required.'}
          </span>
          <span className="right">
            <button className="btn ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="btn primary" onClick={submit} disabled={busy}>
              {editing ? <Pencil size={13} /> : <Plus size={13} />}
              {editing ? 'Save Changes' : 'Add Meeting Room'}
            </button>
          </span>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="field">
          <label>
            Meeting Room Name <span className="req">*</span>
          </label>
          <div className="inp">
            <DoorOpen size={14} />
            <input
              value={form.name}
              placeholder="e.g. Executive Boardroom"
              onChange={(e) => set('name', e.target.value)}
              maxLength={80}
            />
          </div>
          {errors.name && <span className="error-text">{errors.name}</span>}
        </div>
        <div className="field">
          <label>Room Number / Room ID</label>
          <div className="inp">
            <Hash size={14} />
            <input value={form.roomNo} placeholder="e.g. 101" onChange={(e) => set('roomNo', e.target.value)} maxLength={40} />
          </div>
        </div>
        <div className="field">
          <label>Floor Number</label>
          <div className="inp">
            <Layers size={14} />
            <input value={form.floor} placeholder="e.g. 2" onChange={(e) => set('floor', e.target.value)} maxLength={30} />
          </div>
        </div>
        <div className="field">
          <label>Building / Location</label>
          <div className="inp">
            <Building2 size={14} />
            <input value={form.building} placeholder="e.g. Tower A — Hitech City" onChange={(e) => set('building', e.target.value)} maxLength={120} />
          </div>
        </div>
        <div className="field">
          <label>
            Capacity <span className="req">*</span>
          </label>
          <div className="inp">
            <Users size={14} />
            <input type="number" min={1} max={10000} value={form.capacity} placeholder="e.g. 8" onChange={(e) => set('capacity', e.target.value)} />
          </div>
          {errors.capacity && <span className="error-text">{errors.capacity}</span>}
        </div>
        <div className="field">
          <label>Room Availability / Status</label>
          <div className="inp">
            <PowerCircle size={14} />
            <select value={form.available ? 'available' : 'unavailable'} onChange={(e) => set('available', e.target.value === 'available')}>
              <option value="available">Available (open for booking)</option>
              <option value="unavailable">Unavailable (hidden from booking)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="field">
        <label>Room Description</label>
        <div className="inp" style={{ alignItems: 'stretch' }}>
          <AlignLeft size={14} style={{ marginTop: 10 }} />
          <textarea
            value={form.description}
            placeholder="What is this room best suited for?"
            rows={2}
            maxLength={400}
            onChange={(e) => set('description', e.target.value)}
          />
        </div>
        <span className="hint">Shown on the room card — keep it one short sentence.</span>
      </div>

      <div className="field">
        <label>Available Facilities</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
          {KNOWN_FACILITIES.map((f) => (
            <label key={f} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, cursor: 'pointer', userSelect: 'none' }}>
              <input type="checkbox" checked={form.facilities.includes(f)} onChange={() => toggleFacility(f)} />
              {f}
            </label>
          ))}
        </div>
        <div className="inp" style={{ marginTop: 7 }}>
          <Plug size={14} />
          <input
            value={form.otherFacilities}
            placeholder="e.g. Coffee Machine, Bean bags"
            onChange={(e) => set('otherFacilities', e.target.value)}
            maxLength={200}
          />
        </div>
        <span className="hint">Other facilities — comma separated, shown on the room card.</span>
      </div>

      <div className="field">
        <label>Meeting Room Image</label>
        <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewSrc}
            alt="Room preview"
            style={{ width: 150, height: 100, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--border)', flex: 'none', background: '#f4f6f9' }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/webp"
              style={{ display: 'none' }}
              onChange={(e) => onPickImage(e.target.files?.[0])}
            />
            <button className="btn soft sm" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              <Upload size={12} /> {form.image ? 'Replace Image' : 'Upload Image'}
            </button>
            {form.image && (
              <button className="btn ghost sm" onClick={() => set('image', '')} disabled={busy}>
                <X size={12} /> Remove Image
              </button>
            )}
            <span className="hint">
              JPG, PNG or WEBP — up to 2 MB. Leave empty to keep the professional default room picture.
            </span>
            {errors.image && <span className="error-text">{errors.image}</span>}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function RoomDeleteModal({
  room,
  onClose,
  onConfirm,
}: {
  room: Room | null;
  onClose: () => void;
  onConfirm: () => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    const ok = await onConfirm();
    setBusy(false);
    if (ok) onClose();
  };

  if (!room) return null;
  return (
    <Modal
      title="Delete this meeting room?"
      icon={<span className="tile sm red"><Trash2 size={13} /></span>}
      onClose={onClose}
      foot={
        <span className="right">
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn danger" onClick={confirm} disabled={busy}>
            <Trash2 size={13} /> Delete Room
          </button>
        </span>
      }
    >
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={room.image || DEFAULT_ROOM_IMAGE} alt={room.name} style={{ width: 96, height: 64, objectFit: 'cover', borderRadius: 10, flex: 'none' }} />
        <div style={{ minWidth: 0 }}>
          <b style={{ fontSize: 13 }}>{room.name}</b>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3 }}>
            {room.capacity} seats{room.location ? ` · ${room.location}` : ''}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 9, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, padding: '9px 11px', fontSize: 11, color: '#9a3412' }}>
        <ShieldAlert size={14} style={{ flex: 'none', marginTop: 1 }} />
        Rooms with upcoming reservations or meetings are protected — deletion is blocked until they are cancelled or rescheduled. Past booking history keeps the room visible as retired instead of disappearing silently.
      </div>
    </Modal>
  );
}
