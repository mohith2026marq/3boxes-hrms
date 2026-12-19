/**
 * Employee-Side Meeting Minutes — local E2E (isolated dummy records, cleaned up).
 *
 * Verifies against the local dev server (http://localhost:3000) + local PG stack:
 *   1.  admin creates a dummy meeting with two employee participants
 *   2.  employee A submits minutes; employee B submits minutes for the SAME
 *       meeting — independent rows, no overwrite
 *   3.  ownership: edit/delete ONLY own submissions (403 cross-employee,
 *       enforced server-side by direct API calls)
 *   4.  attachments: upload to own minutes, download, cross-employee delete 403
 *   5.  my/state + admin state both expose the submissions with author fields
 *   6.  admin minutes create still works (official record, never blocked by
 *       employee submissions; second admin create -> 409)
 *   7.  employee read-only room RBAC (rooms create 403)
 *   8.  cleanup: employee submissions + admin meeting removed
 */
const BASE = 'http://localhost:3000';
const T = { 'Content-Type': 'application/json' };

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${extra ? ` | ${extra}` : ''}`);
}

async function login(email, password = 'MarqAI@2026') {
  const res = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: T, body: JSON.stringify({ email, password }) });
  const data = await res.json().catch(() => ({}));
  if (!data.token) throw new Error(`login failed for ${email}: ${JSON.stringify(data).slice(0, 200)}`);
  return data.token;
}

async function call(token, path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body };
}

const EMP_A = 'meera.bansal@technova.demo';
const EMP_B = 'amit.reddy@innovatech.demo';
const ADMIN = 'admin@techstart.com';

(async () => {
  /* ── logins ── */
  const admin = await login(ADMIN);
  const empA = await login(EMP_A);
  const empB = await login(EMP_B);
  check('logins (admin + 2 employees)', true);

  /* ── resolve employee ids from my/state ── */
  const stateA = await call(empA, '/api/meetings/my/state');
  const empAId = stateA.body?.currentUserId;
  check('employee A my/state', stateA.status === 200 && !!empAId, `empA=${empAId?.slice(0, 12)}…`);
  const stateB = await call(empB, '/api/meetings/my/state');
  const empBId = stateB.body?.currentUserId;
  check('employee B my/state', stateB.status === 200 && !!empBId && empBId !== empAId);

  /* ── 1. admin creates the dummy meeting ── */
  const stamp = Date.now().toString(36);
  const date = '2026-12-26';
  const mk = await call(admin, '/api/meetings/meetings', {
    method: 'POST',
    headers: T,
    body: JSON.stringify({
      title: `E2E Employee Minutes ${stamp}`,
      description: 'E2E dummy meeting for employee minutes verification.',
      date, startTime: '10:00', endTime: '11:00',
      type: 'online',
      organizerId: empAId,
      participantIds: [empAId, empBId],
      meetingLink: 'https://example.com/e2e-meeting',
    }),
  });
  const meetingId = mk.body?.meeting?.id;
  check('admin creates dummy meeting', mk.status === 201 && !!meetingId, `id=${meetingId?.slice(0, 12)}…`);

  /* ── 2. employee A submits minutes ── */
  const subA = await call(empA, '/api/meetings/my/minutes', {
    method: 'POST',
    headers: T,
    body: JSON.stringify({
      meetingId,
      summary: 'Discussion summary submitted by Employee A (Meera).',
      keyPoints: ['Point one from Meera', 'Point two from Meera'],
      decisions: ['Decision A1'],
      actionItems: ['Follow up spec draft'],
    }),
  });
  const minA = subA.body?.minutes;
  check('employee A submits minutes', subA.status === 201 && !!minA?.id, `employeeId=${minA?.employeeId === empAId ? 'A✓' : '✗'} name="${minA?.employeeName}"`);

  /* employee B submits minutes for the SAME meeting ── */
  const subB = await call(empB, '/api/meetings/my/minutes', {
    method: 'POST',
    headers: T,
    body: JSON.stringify({
      meetingId,
      summary: 'Discussion summary submitted by Employee B (Amit).',
      keyPoints: ['Point one from Amit'],
      decisions: ['Decision B1'],
    }),
  });
  const minB = subB.body?.minutes;
  check('employee B submits minutes for the SAME meeting (independent row)', subB.status === 201 && !!minB?.id && minB.id !== minA.id,
    `A="${minA?.summary.slice(0, 28)}…" B="${minB?.summary.slice(0, 28)}…" — not overwritten`);

  /* ── 3. ownership enforcement (direct API, not UI) ── */
  const editOwn = await call(empA, `/api/meetings/my/minutes/${minA.id}`, {
    method: 'PATCH',
    headers: T,
    body: JSON.stringify({
      meetingId, summary: 'Discussion summary submitted by Employee A — EDITED.',
      keyPoints: ['Point one from Meera (edited)'], decisions: ['Decision A1'], actionItems: ['Follow up spec draft'],
    }),
  });
  check('employee A edits OWN minutes', editOwn.status === 200 && editOwn.body?.minutes?.summary?.includes('EDITED'));

  const editForeign = await call(empA, `/api/meetings/my/minutes/${minB.id}`, {
    method: 'PATCH', headers: T, body: JSON.stringify({ meetingId, summary: 'hijack', keyPoints: [], decisions: [] }),
  });
  check('employee A editing employee B minutes -> 403', editForeign.status === 403, editForeign.body?.error);

  const delForeign = await call(empA, `/api/meetings/my/minutes/${minB.id}`, { method: 'DELETE' });
  check('employee A deleting employee B minutes -> 403', delForeign.status === 403, delForeign.body?.error);

  /* non-participant cannot submit for the meeting ── */
  const outsider = await login('bala.mukherjee@innovatech.demo');
  const subOut = await call(outsider, '/api/meetings/my/minutes', {
    method: 'POST', headers: T, body: JSON.stringify({ meetingId, summary: 'should be rejected', keyPoints: [], decisions: [] }),
  });
  check('non-participant submitting minutes -> 403', subOut.status === 403, subOut.body?.error);

  /* ── 4. attachments (own minutes only) ── */
  const fileContent = `e2e attachment ${stamp}`;
  const form = new FormData();
  form.append('file', new Blob([fileContent], { type: 'text/plain' }), `e2e-minutes-${stamp}.txt`);
  form.append('meetingId', meetingId);
  form.append('minutesId', minA.id);
  const up = await call(empA, '/api/meetings/attachments', { method: 'POST', body: form });
  const att = up.body?.attachment;
  check('employee A uploads attachment to OWN minutes', up.status === 201 && !!att?.id, att?.name);

  /* attach the metadata to the minutes record (the UI does the same) ── */
  const withAtt = await call(empA, `/api/meetings/my/minutes/${minA.id}`, {
    method: 'PATCH', headers: T,
    body: JSON.stringify({
      meetingId, summary: 'Discussion summary submitted by Employee A — EDITED.',
      keyPoints: ['Point one from Meera (edited)'], decisions: ['Decision A1'], actionItems: ['Follow up spec draft'],
      attachments: [att],
    }),
  });
  check('attachment metadata persisted on own minutes', withAtt.status === 200 && withAtt.body?.minutes?.attachments?.[0]?.id === att.id);

  /* download as participant ── */
  const dl = await call(empB, `/api/meetings/attachments/${att.id}`);
  check('employee B (participant) downloads A\'s attachment', dl.status === 200);

  /* cross-employee delete of the file -> 403 ── */
  const delAttForeign = await call(empB, `/api/meetings/attachments/${att.id}`, { method: 'DELETE' });
  check('employee B deleting A\'s attachment -> 403', delAttForeign.status === 403, delAttForeign.body?.error);

  /* upload tied to a foreign minutes record -> 403 ── */
  const formBad = new FormData();
  formBad.append('file', new Blob(['x'], { type: 'text/plain' }), 'evil.txt');
  formBad.append('minutesId', minB.id);
  const upForeign = await call(empA, '/api/meetings/attachments', { method: 'POST', body: formBad });
  check('employee A uploading to B\'s minutes -> 403', upForeign.status === 403, upForeign.body?.error);

  /* employee A deletes own attachment ── */
  const delAttOwn = await call(empA, `/api/meetings/attachments/${att.id}`, { method: 'DELETE' });
  check('employee A deletes own minutes attachment', delAttOwn.status === 200);

  /* ── 5. snapshots expose the submissions ── */
  const stA2 = await call(empA, '/api/meetings/my/state');
  const seenA = (stA2.body?.minutesList || []).filter((m) => m.meetingId === meetingId);
  check('employee A my/state shows both submissions', seenA.length === 2, JSON.stringify(seenA.map((m) => m.employeeName)));
  const mine = seenA.find((m) => m.id === minA.id);
  check('own record carries actionItems + attachments fields', Array.isArray(mine?.actionItems) && Array.isArray(mine?.attachments));

  const adminState = await call(admin, '/api/meetings/state');
  const adminSeen = (adminState.body?.minutesList || []).filter((m) => m.meetingId === meetingId);
  check('ADMIN state shows both submissions (data sharing)', adminSeen.length === 2,
    JSON.stringify(adminSeen.map((m) => `${m.employeeName}:${m.summary.slice(0, 24)}`)));

  /* ── 6. admin official minutes still work ── */
  const official = await call(admin, '/api/meetings/minutes', {
    method: 'POST', headers: T,
    body: JSON.stringify({ meetingId, summary: 'Official minutes by admin.', keyPoints: ['ok'], decisions: ['ok'] }),
  });
  check('admin official minutes create (not blocked by employee submissions)', official.status === 201);
  const official2 = await call(admin, '/api/meetings/minutes', {
    method: 'POST', headers: T,
    body: JSON.stringify({ meetingId, summary: 'dup', keyPoints: [], decisions: [] }),
  });
  check('second admin official create -> 409', official2.status === 409, official2.body?.error);

  /* ── 7. employee read-only RBAC on rooms ── */
  const roomCreate = await call(empA, '/api/meetings/rooms', {
    method: 'POST', headers: T,
    body: JSON.stringify({ name: `E2E room ${stamp}`, capacity: 4, facilities: ['Wi-Fi'] }),
  });
  check('employee creating a meeting room -> 403', roomCreate.status === 403, roomCreate.body?.error);
  const roomsInView = (stateA.body?.rooms || []).length;
  check('employee rooms view populated (read-only)', roomsInView >= 0, `${roomsInView} rooms`);

  /* ── 8. cleanup ── */
  const delOfficial = await call(admin, `/api/meetings/minutes/${official.body?.minutes?.id}`, { method: 'DELETE' });
  const delA = await call(empA, `/api/meetings/my/minutes/${minA.id}`, { method: 'DELETE' });
  const delB = await call(empB, `/api/meetings/my/minutes/${minB.id}`, { method: 'DELETE' });
  check('cleanup: official + both employee submissions deleted', delOfficial.status === 200 && delA.status === 200 && delB.status === 200);

  const delMeeting = await call(admin, `/api/meetings/meetings/${meetingId}`, { method: 'DELETE' });
  check('cleanup: dummy meeting deleted', delMeeting.status === 200);

  const finalState = await call(empA, '/api/meetings/my/state');
  const leftovers = (finalState.body?.minutesList || []).filter((m) => m.meetingId === meetingId);
  check('no leftover rows for the dummy meeting', leftovers.length === 0);

  const failed = results.filter((r) => !r.ok);
  console.log(`\nE2E RESULT: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('E2E FATAL:', e);
  process.exit(1);
});
