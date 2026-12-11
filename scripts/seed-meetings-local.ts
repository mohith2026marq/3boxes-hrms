/**
 * Local QA seed for the Meetings module DB integration test.
 * Creates the minimum platform structure (tenant → company group → company →
 * department/designation) plus employees and login users against the local
 * embedded PostgreSQL (127.0.0.1:5433).
 *
 * Run: DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5433/postgres \
 *        npx tsx scripts/seed-meetings-local.ts
 */
import bcryptjs from 'bcryptjs';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');
const adapter = /localhost|127\.0\.0\.1/i.test(connectionString) ? new PrismaPg({ connectionString }) : undefined;
const prisma = new PrismaClient(adapter ? { adapter } : undefined);

const PASSWORD = 'MarqAI@2026';

const PEOPLE: [string, string, string, string][] = [
  // name, role/title, department, email-username
  ['Tenant Admin', 'HR Administrator', 'Administration', 'tenantadmin@3boxeshrms.com'],
  ['Nisha Verma', 'Executive Assistant', 'Administration', 'nisha.verma@3boxeshrms.com'],
  ['Priya Sharma', 'Product Manager', 'Product', 'priya.sharma@3boxeshrms.com'],
  ['Rahul Mehta', 'Marketing Lead', 'Marketing', 'rahul.mehta@3boxeshrms.com'],
  ['Sneha Patil', 'Customer Success Manager', 'Customer Success', 'sneha.patil@3boxeshrms.com'],
  ['Vikram Singh', 'L&D Manager', 'Human Resources', 'vikram.singh@3boxeshrms.com'],
  ['Arjun Nair', 'Engineering Lead', 'Engineering', 'arjun.nair@3boxeshrms.com'],
  ['Kavya Reddy', 'Finance Analyst', 'Finance', 'kavya.reddy@3boxeshrms.com'],
];

async function main() {
  const pwHash = await bcryptjs.hash(PASSWORD, 12);

  const tenant = await prisma.tenant.upsert({
    where: { slug: '3boxes-hrms-demo' },
    update: {},
    create: { name: '3 Boxes HRMS Demo', slug: '3boxes-hrms-demo', plan: 'enterprise', status: 'active', country: 'IN', currency: 'INR', timezone: 'UTC' },
  });

  const group = await prisma.companyGroup.findFirst({ where: { tenantId: tenant.id } })
    ?? await prisma.companyGroup.create({ data: { name: 'TechCorp Global Group', tenantId: tenant.id } });

  const company = await prisma.company.findFirst({ where: { companyGroupId: group.id } })
    ?? await prisma.company.create({
        data: { name: 'TechCorp Global', code: 'TCG', companyGroupId: group.id, country: 'IN', currency: 'INR' },
      });

  const adminDept = await prisma.department.findFirst({ where: { companyId: company.id } })
    ?? await prisma.department.create({ data: { name: 'Administration', companyId: company.id } });

  // Every department the seed people reference must exist.
  const deptNames = Array.from(new Set(PEOPLE.map(([, , d]) => d)));
  const deptIds: Record<string, string> = { [adminDept.name]: adminDept.id };
  for (const dn of deptNames) {
    if (deptIds[dn]) continue;
    const d = await prisma.department.findFirst({ where: { companyId: company.id, name: dn } })
      ?? await prisma.department.create({ data: { name: dn, companyId: company.id } });
    deptIds[dn] = d.id;
  }
  const desgIds: Record<string, string> = {};
  for (const [name, title, dept] of PEOPLE) {
    if (desgIds[dept]) continue;
    const d = await prisma.designation.findFirst({ where: { departmentId: deptIds[dept], title } })
      ?? await prisma.designation.create({ data: { departmentId: deptIds[dept], title } });
    desgIds[dept] = d.id;
  }

  const adminUser = await prisma.user.upsert({
    where: { email: 'tenantadmin@3boxeshrms.com' },
    update: { password: pwHash, role: 'tenant_admin', status: 'active' },
    create: { email: 'tenantadmin@3boxeshrms.com', password: pwHash, name: 'Tenant Admin', role: 'tenant_admin', status: 'active', tenantId: tenant.id },
  });
  await prisma.user.upsert({
    where: { email: 'employee@3boxeshrms.com' },
    update: { password: pwHash, role: 'employee', status: 'active' },
    create: { email: 'employee@3boxeshrms.com', password: pwHash, name: 'Demo Employee', role: 'employee', status: 'active', tenantId: tenant.id },
  });

  let n = 0;
  for (const [name, , dept, email] of PEOPLE) {
    n++;
    const [first, ...rest] = name.split(' ');
    const last = rest.join(' ') || '-';
    const user = email === adminUser.email ? adminUser : null;
    await prisma.employee.upsert({
      where: { employeeId: `EMP-${String(n).padStart(4, '0')}` },
      update: {},
      create: {
        employeeId: `EMP-${String(n).padStart(4, '0')}`,
        firstName: first,
        lastName: last,
        email,
        userId: user?.id ?? null,
        departmentId: deptIds[dept],
        designationId: desgIds[dept],
        companyId: company.id,
        dateOfJoining: new Date('2026-01-05'),
        status: 'active',
      },
    });
  }

  console.log('[seed] tenant:', tenant.slug, '| company:', company.name, '| employees:', n, '| login: tenantadmin@3boxeshrms.com /', PASSWORD);
}

main()
  .catch((e) => {
    console.error('[seed] failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
