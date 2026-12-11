import { NextRequest, NextResponse } from 'next/server';
import { getDb, getPlatformDb } from '@/lib/tenant-db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { scanContentForPII } from '@/lib/dlp';

/** Shared include shape for FileNode responses (versions WITHOUT contentBase64 bytes). */
const FILE_NODE_INCLUDE = {
  uploadedBy: { select: { id: true, firstName: true, lastName: true, avatar: true } },
  _count: { select: { versions: true, shareLinks: true } },
  versions: {
    orderBy: { versionNumber: 'desc' },
    select: {
      id: true, versionNumber: true, sizeBytes: true, createdAt: true,
      changeLog: true, mimeType: true, checksum: true,
      uploadedBy: { select: { id: true, firstName: true, lastName: true, avatar: true } },
    },
  },
} as const;

/**
 * GET /api/collaboration/files?driveType=personal|project|company&projectId=xxx&companyId=xxx&parentId=xxx&trashed=1
 *
 * REQ-COL-08: Granular Storage Hierarchies
 *   - Personal Drive: visible only to employee + manager
 *   - Project Drive: visible to all project members
 *   - Company Drive: visible to all employees of a sub-company
 *
 * `trashed=1` lists soft-deleted nodes (isActive false) — the Trash view.
 * The response also carries `storage` with REAL per-drive byte totals (sum of
 * sizeBytes over active nodes) and the configured StorageQuota (if any), so
 * the UI never has to fabricate storage stats.
 */
export async function GET(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const driveType = searchParams.get('driveType') || 'personal';
    const projectId = searchParams.get('projectId');
    const companyId = searchParams.get('companyId');
    const parentId = searchParams.get('parentId') || null;
    const trashed = searchParams.get('trashed') === '1';

    const employee = await db.employee.findFirst({ where: { userId: decoded.userId } });
    if (!employee) return NextResponse.json({ files: [] });

    const where: Record<string, unknown> = {
      driveType,
      isActive: trashed ? false : true,
    };
    // Trashed items are listed across the whole drive (no parent scoping —
    // their parent may itself be trashed).
    if (!trashed) where.parentId = parentId;

    if (driveType === 'personal') {
      where.ownerEmployeeId = employee.id;
    } else if (driveType === 'project') {
      where.projectId = projectId;
    } else if (driveType === 'company') {
      where.companyId = companyId;
    }

    const files = await db.fileNode.findMany({
      where,
      orderBy: [{ nodeType: 'asc' }, { name: 'asc' }], // folders first
      include: FILE_NODE_INCLUDE,
    });

    // ── Real storage totals (sum sizeBytes of active nodes) + configured quota ──
    let storage: {
      personalBytes: number;
      projectBytes: number;
      companyBytes: number;
      quotaBytes: { total: number; personal: number; project: number; company: number } | null;
    } = { personalBytes: 0, projectBytes: 0, companyBytes: 0, quotaBytes: null };
    try {
      const tenantId = typeof decoded.tenantId === 'string' ? decoded.tenantId : null;
      const [personalAgg, projectAgg, companyAgg, quota] = await Promise.all([
        db.fileNode.aggregate({
          _sum: { sizeBytes: true },
          where: { driveType: 'personal', isActive: true, ownerEmployeeId: employee.id },
        }),
        db.fileNode.aggregate({
          _sum: { sizeBytes: true },
          where: { driveType: 'project', isActive: true },
        }),
        db.fileNode.aggregate({
          _sum: { sizeBytes: true },
          where: { driveType: 'company', isActive: true },
        }),
        tenantId
          ? db.storageQuota.findUnique({ where: { tenantId } }).catch(() => null)
          : Promise.resolve(null),
      ]);
      storage = {
        personalBytes: personalAgg._sum.sizeBytes ?? 0,
        projectBytes: projectAgg._sum.sizeBytes ?? 0,
        companyBytes: companyAgg._sum.sizeBytes ?? 0,
        quotaBytes: quota
          ? {
              total: quota.totalQuotaBytes,
              personal: quota.personalQuotaBytes,
              project: quota.projectQuotaBytes,
              company: quota.companyQuotaBytes,
            }
          : null,
      };
    } catch (aggError) {
      console.error('GET files storage aggregates error:', aggError);
    }

    return NextResponse.json({ files, storage });
  } catch (error) {
    console.error('GET files error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/collaboration/files
 * Body: { name, driveType, projectId?, companyId?, parentId?, nodeType: 'file'|'folder', mimeType?, sizeBytes?, storagePath?, description?, watermarkEnabled? }
 *
 * REQ-COL-09: Versioning — first version auto-created
 * REQ-SEC-EMP-01: DLP scan on file name + description
 * REQ-SEC-EMP-04: Watermark enabled per file
 *
 * NOTE: this JSON route stores METADATA only (no bytes). Real byte uploads
 * go through POST /api/collaboration/files/upload (multipart/form-data),
 * which stores the bytes in FileVersion.contentBase64.
 */
export async function POST(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const body = await request.json();
    const {
      name, driveType, projectId, companyId, parentId, nodeType = 'file',
      mimeType, sizeBytes = 0, storagePath, description, watermarkEnabled = false,
      changeLog,
    } = body;

    if (!name || !driveType) return NextResponse.json({ error: 'name and driveType are required' }, { status: 400 });
    if (!['personal', 'project', 'company'].includes(driveType)) {
      return NextResponse.json({ error: 'Invalid driveType' }, { status: 400 });
    }
    if (driveType === 'project' && !projectId) {
      return NextResponse.json({ error: 'projectId required for project drive' }, { status: 400 });
    }
    if (driveType === 'company' && !companyId) {
      return NextResponse.json({ error: 'companyId required for company drive' }, { status: 400 });
    }

    const employee = await db.employee.findFirst({ where: { userId: decoded.userId } });
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

    // REQ-SEC-EMP-01: DLP scan on name + description
    const dlpContent = `${name}\n${description || ''}`;
    const dlpResult = scanContentForPII(dlpContent);

    let dlpScanStatus = 'clean';
    let dlpFlags: string | null = null;
    if (dlpResult.action === 'block') {
      await db.dLPScanLog.create({
        data: {
          sourceType: 'file_upload',
          sourceId: 'pending',
          userId: employee.id,
          patterns: JSON.stringify(dlpResult.patterns),
          riskScore: dlpResult.riskScore,
          action: 'block',
          reasonText: dlpResult.reason,
        },
      });
      return NextResponse.json({
        error: 'File upload blocked by DLP policy',
        reason: dlpResult.reason,
      }, { status: 422 });
    }
    if (dlpResult.action === 'flag') {
      dlpScanStatus = 'flagged';
      dlpFlags = JSON.stringify(dlpResult.patterns);
    }

    // Create file node + initial version in a transaction
    const file = await db.fileNode.create({
      data: {
        name,
        driveType,
        ownerEmployeeId: driveType === 'personal' ? employee.id : null,
        projectId: driveType === 'project' ? projectId : null,
        companyId: driveType === 'company' ? companyId : null,
        parentId: parentId || null,
        nodeType,
        mimeType,
        sizeBytes,
        storagePath,
        currentVersion: 1,
        dlpScanStatus,
        dlpFlags,
        watermarkEnabled,
        description,
        uploadedById: employee.id,
        versions: nodeType === 'file' ? {
          create: {
            versionNumber: 1,
            sizeBytes,
            storagePath: storagePath || '',
            mimeType,
            uploadedById: employee.id,
            changeLog: changeLog || 'Initial upload',
            isActive: true,
          },
        } : undefined,
      },
      include: FILE_NODE_INCLUDE,
    });

    // Log DLP flag if applicable
    if (dlpResult.action === 'flag') {
      await db.dLPScanLog.create({
        data: {
          sourceType: 'file_upload',
          sourceId: file.id,
          userId: employee.id,
          patterns: JSON.stringify(dlpResult.patterns),
          riskScore: dlpResult.riskScore,
          action: 'flag',
          reasonText: dlpResult.reason,
        },
      });
    }

    return NextResponse.json({ file }, { status: 201 });
  } catch (error) {
    console.error('POST files error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * PATCH /api/collaboration/files
 * Body: { id, isActive?, name?, description?, watermarkEnabled? }
 *
 * Minimal update handler. Primary use: the Trash "Restore" button
 * (PATCH { id, isActive: true } moves the node out of the trash).
 * Unknown fields (e.g. `starred` from the client star toggle, which has no
 * DB column) are ignored gracefully so the toggle never errors.
 */
export async function PATCH(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const body = await request.json();
    const { id, isActive, name, description, watermarkEnabled } = body;
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

    const data: Record<string, unknown> = {};
    if (typeof isActive === 'boolean') data.isActive = isActive;
    if (typeof name === 'string' && name.trim()) data.name = name.trim();
    if (typeof description === 'string') data.description = description;
    if (typeof watermarkEnabled === 'boolean') data.watermarkEnabled = watermarkEnabled;

    const file = await db.fileNode.update({
      where: { id },
      data,
      include: FILE_NODE_INCLUDE,
    });
    return NextResponse.json({ file });
  } catch (error) {
    const prismaCode = (error as { code?: string })?.code;
    if (prismaCode === 'P2025') {
      return NextResponse.json({ error: 'File not found' }, { status: 404 });
    }
    console.error('PATCH files error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * DELETE /api/collaboration/files?id=xx[&permanent=1]
 *
 * Soft delete by default: sets isActive=false so the node shows up in the
 * Trash view (GET ?trashed=1) and can be restored via PATCH { isActive: true }.
 * `permanent=1` hard-deletes the node (versions and share links cascade).
 */
export async function DELETE(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
    const permanent = searchParams.get('permanent') === '1';

    if (permanent) {
      await db.fileNode.delete({ where: { id } });
      return NextResponse.json({ ok: true, permanent: true });
    }

    const file = await db.fileNode.update({
      where: { id },
      data: { isActive: false },
      include: FILE_NODE_INCLUDE,
    });
    return NextResponse.json({ ok: true, trashed: true, file });
  } catch (error) {
    const prismaCode = (error as { code?: string })?.code;
    if (prismaCode === 'P2025') {
      return NextResponse.json({ error: 'File not found' }, { status: 404 });
    }
    console.error('DELETE files error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
