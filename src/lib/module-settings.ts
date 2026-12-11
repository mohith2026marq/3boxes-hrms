/**
 * 3Boxes HRMS — module settings persistence helper (client-side).
 *
 * Real persistence for module "settings" pages via the existing
 * /api/governance-settings route (Setting model rows: tenantId, category,
 * key, value, dataType). GET ?category=<cat> returns { settings: [...] };
 * PUT { key, value, category } upserts a single setting (admin roles only).
 *
 * Consumers: src/components/ModuleSettingsPanel.tsx and the per-module
 * settings pages (onboarding / travel / accounts / clients / crm / assets /
 * docs / performance / recruitment), the setup wizard (steps 6-7) and the
 * notifications tab of /settings.
 *
 * Errors are never swallowed — a failed load/save rejects with the real
 * server message so callers can surface it honestly (toast.error).
 */

import { getAuthHeaders } from '@/lib/token-storage';

/** Extract the human-readable error message from a non-ok Response. */
async function responseErrorMessage(res: Response): Promise<string> {
  let message = `Request failed with status ${res.status}`;
  try {
    const data = await res.json();
    if (data && typeof data.error === 'string' && data.error) {
      message = data.error;
    }
  } catch {
    // Body was not JSON (or empty) — keep the status-based message.
  }
  return message;
}

/**
 * Load all settings rows for a category.
 * Returns { key: value } (values are the stored strings).
 * Rejects with the server error on non-ok responses and propagates
 * network errors from fetch itself.
 */
export async function loadModuleSettings(category: string): Promise<Record<string, string>> {
  const res = await fetch(`/api/governance-settings?category=${encodeURIComponent(category)}`, {
    headers: getAuthHeaders(),
  });

  if (!res.ok) {
    throw new Error(await responseErrorMessage(res));
  }

  const data = await res.json();
  const rows: unknown[] = Array.isArray(data?.settings) ? data.settings : [];

  const values: Record<string, string> = {};
  for (const row of rows) {
    if (row && typeof (row as { key?: unknown }).key === 'string') {
      const raw = (row as { key: string; value?: unknown }).value;
      if (raw !== undefined && raw !== null) {
        values[(row as { key: string }).key] = String(raw);
      }
    }
  }
  return values;
}

/**
 * Save settings for a category — one sequential upsert (PUT) per key.
 * Any failure rejects with the offending key and the server message;
 * keys before the failure may already be persisted.
 */
export async function saveModuleSettings(
  category: string,
  values: Record<string, string | number | boolean>
): Promise<void> {
  for (const [key, value] of Object.entries(values)) {
    const res = await fetch('/api/governance-settings', {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ key, value, category }),
    });

    if (!res.ok) {
      throw new Error(`Failed to save "${key}": ${await responseErrorMessage(res)}`);
    }
  }
}
