/**
 * Role-based nav visibility verification for the Meetings UI split.
 * Mirrors the exact filtering rules used by src/components/Sidebar.tsx:
 *   1. item.roles allowlist  -> effectiveRoles.some(r => item.roles.includes(r))
 *   2. self-service hide     -> isSelfServiceRole(role) && !item.roles && !isSelfServicePathAllowed(href)
 *   3. no moduleKey && no roles -> admin-only
 * plus LEGACY_ROLE_MAP migration for effectiveRoles.
 */
import { LEGACY_ROLE_MAP, isSelfServiceRole, isSelfServicePathAllowed } from '../src/lib/roleAccess';
import { navSections } from '../src/lib/navData';

const collaboration = navSections.find((s) => s.key === 'collaboration');
if (!collaboration) throw new Error('collaboration section missing');

const meetingItems = collaboration.items.filter(
  (i) => i.href === '/meetings' || i.href.startsWith('/my-meetings') || i.href === '#my-meetings-divider'
);

function visibleFor(role: string): string[] {
  const effectiveRoles = Array.from(new Set([role, LEGACY_ROLE_MAP[role] || role])).filter(Boolean);
  return meetingItems
    .filter((item) => {
      if (item.roles) {
        if (!effectiveRoles.some((r) => item.roles!.includes(r))) return false;
      }
      if (isSelfServiceRole(role) && !item.roles && !isSelfServicePathAllowed(item.href)) return false;
      if (!item.moduleKey && !item.roles) {
        return effectiveRoles.some((r) => ['super_admin', 'tenant_admin', 'ceo', 'admin'].includes(r));
      }
      return true;
    })
    .map((i) => `${i.label} → ${i.href}`);
}

const cases: Array<[string, string[] /* must NOT appear */, string[] /* must appear */]> = [
  ['tenant_admin', ['/my-meetings'], ['/meetings']],
  ['admin', ['/my-meetings'], ['/meetings']],
  ['ceo', ['/my-meetings'], ['/meetings']],
  ['manager', ['/my-meetings'], ['/meetings']],
  ['super_admin', ['/my-meetings'], ['/meetings']],
  ['employee', ['/meetings'], ['/my-meetings', '/my-meetings/all', '/my-meetings/rooms', '/my-meetings/minutes', '/my-meetings/actions']],
  ['finance', ['/meetings'], ['/my-meetings']],
  ['it_admin', ['/meetings'], ['/my-meetings']],
];

let failed = 0;
for (const [role, hidden, shown] of cases) {
  const vis = visibleFor(role);
  const problems: string[] = [];
  for (const h of hidden) if (vis.some((v) => v.includes(h))) problems.push(`should NOT see ${h}`);
  for (const s of shown) if (!vis.some((v) => v.includes(s))) problems.push(`should see ${s}`);
  if (problems.length) { failed++; console.log(`FAIL [${role}] ${problems.join('; ')}`); }
  else console.log(`PASS [${role}] nav: ${vis.join(' | ')}`);
}

// divider check: the My Meetings divider must disappear for admins and stay for employees
const divider = meetingItems.find((i) => i.href === '#my-meetings-divider')!;
const adminSeesDivider = (visibleFor('tenant_admin').some((v) => v.includes('My Meetings')));
const empSeesDivider = (visibleFor('employee').some((v) => v.includes('My Meetings')));
if (adminSeesDivider) { failed++; console.log('FAIL divider visible to tenant_admin'); }
if (!empSeesDivider) { failed++; console.log('FAIL divider hidden from employee'); }
if (!adminSeesDivider && empSeesDivider) console.log('PASS divider: admin hidden, employee visible');

console.log(failed ? `\n${failed} FAILURES` : '\nALL NAV-VISIBILITY CHECKS PASSED');
process.exit(failed ? 1 : 0);
