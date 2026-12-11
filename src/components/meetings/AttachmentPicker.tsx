'use client';
/* =========================================================================
 * AttachmentPicker — real local-device file uploads for the Meetings module.
 * -------------------------------------------------------------------------
 * Opens the browser file-selection dialog (multi-select), shows each file's
 * name / type / size with a remove button, uploads the actual file content
 * through the store (localStorage-backed in prototype mode, the server file
 * store when signed in) and reports per-file upload progress plus meaningful
 * success / error messages.
 * ======================================================================= */
import React, { useRef, useState } from 'react';
import { FilePlus2, X, UploadCloud, CheckCircle2, AlertCircle } from 'lucide-react';
import { useApp } from './DataProvider';
import type { Attachment } from '@/lib/meetings/types';
import { ATTACHMENT_ACCEPT, extKind, fmtBytes } from '@/lib/meetings/utils';

interface UploadingFile {
  key: string;
  name: string;
  pct: number;
  error?: string;
}

const KIND_LABEL: Record<string, string> = {
  pdf: 'PDF Document',
  pptx: 'PowerPoint',
  docx: 'Word Document',
  xlsx: 'Excel Sheet',
  image: 'Image',
  other: 'File',
};

export default function AttachmentPicker({
  value,
  onChange,
  context,
  compact,
}: {
  value: Attachment[];
  onChange: (next: Attachment[]) => void;
  context?: { meetingId?: string; minutesId?: string };
  compact?: boolean; // true inside modals — smaller button
}) {
  const { actions, toast } = useApp();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploads, setUploads] = useState<UploadingFile[]>([]);

  const openPicker = () => inputRef.current?.click();

  const onFilesChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // allow re-selecting the same file later
    if (files.length === 0) return;

    // accumulate across the async loop — `value` (props) would be stale
    // inside the closures below, dropping files uploaded earlier in the batch.
    let acc = value;
    for (const file of files) {
      const key = `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 6)}`;
      const dup = acc.some((a) => a.name === file.name && a.sizeBytes === file.size);
      if (dup) {
        toast(`“${file.name}” is already attached.`, 'error');
        continue;
      }
      setUploads((u) => [...u, { key, name: file.name, pct: 0 }]);
      try {
        const att = await actions.uploadAttachment(
          file,
          context ?? {},
          (pct) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, pct } : x)))
        );
        acc = [...acc, att];
        onChange(acc);
        setUploads((u) => u.filter((x) => x.key !== key));
        toast(`“${att.name}” uploaded (${att.size}).`, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Uploading “${file.name}” failed.`;
        setUploads((u) => u.map((x) => (x.key === key ? { ...x, error: msg } : x)));
        toast(msg, 'error');
        setTimeout(() => setUploads((u) => u.filter((x) => x.key !== key || !x.error)), 6000);
      }
    }
  };

  const removeAttachment = (att: Attachment, idx: number) => {
    if (att.stored && att.id) actions.deleteAttachmentFile(att);
    onChange(value.filter((_, i) => i !== idx));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        style={{ display: 'none' }}
        onChange={onFilesChosen}
        aria-label="Choose attachment files"
      />
      <button
        type="button"
        className={compact ? 'btn ghost sm' : 'btn ghost sm'}
        style={{ width: '100%', height: compact ? 34 : 38 }}
        onClick={openPicker}
        title="Choose files from your device"
      >
        <FilePlus2 size={13} /> Add Attachment
      </button>
      <span className="hint" style={{ fontSize: 9.5 }}>
        Select files from your device — multiple files allowed. PDF, Office, images, ZIP up to 2 MB each (10 MB signed in).
      </span>

      {value.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {value.map((a, i) => (
            <span key={(a.id ?? a.name) + i} className="attendee" title={a.mime ? `${a.mime} · ${a.size}` : a.size}>
              <i
                style={{
                  width: 6, height: 6, borderRadius: 2, flex: 'none', display: 'inline-block',
                  background: a.stored ? 'var(--green)' : 'var(--faint)',
                }}
                title={a.stored ? 'File stored' : 'Prototype placeholder'}
              />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
              <small style={{ color: 'var(--faint)', fontWeight: 500, flex: 'none' }}>
                {KIND_LABEL[a.kind] ?? 'File'} · {a.size}
              </small>
              <button onClick={() => removeAttachment(a, i)} aria-label={`Remove ${a.name}`} title="Remove attachment">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {uploads.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {uploads.map((u) => (
            <div
              key={u.key}
              style={{
                border: u.error ? '1px solid #fecaca' : '1px solid #dbeafe',
                background: u.error ? '#fef2f2' : 'var(--blue-soft)',
                borderRadius: 9, padding: '6px 9px', fontSize: 10.5,
                display: 'flex', alignItems: 'center', gap: 7,
              }}
            >
              {u.error ? (
                <AlertCircle size={12} style={{ stroke: '#dc2626', flex: 'none' }} />
              ) : u.pct >= 100 ? (
                <CheckCircle2 size={12} style={{ stroke: 'var(--green-deep)', flex: 'none' }} />
              ) : (
                <UploadCloud size={12} style={{ stroke: 'var(--blue)', flex: 'none' }} />
              )}
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {u.name}
                {u.error ? <div style={{ color: '#b91c1c', fontSize: 9.5, marginTop: 2 }}>{u.error}</div> : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
                    <span style={{ height: 4, flex: 1, background: '#dbeafe', borderRadius: 3, overflow: 'hidden', display: 'inline-block' }}>
                      <span style={{ display: 'block', width: `${u.pct}%`, height: '100%', background: 'var(--blue)', transition: 'width .15s' }} />
                    </span>
                    <span style={{ flex: 'none', color: 'var(--muted)' }}>{u.pct >= 100 ? 'stored' : `${u.pct}%`}</span>
                  </div>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Human metadata for display of an already-uploaded attachment chip. */
export function attachmentMeta(a: Attachment): { label: string; size: string } {
  return { label: KIND_LABEL[a.kind] ?? 'File', size: a.size };
}
