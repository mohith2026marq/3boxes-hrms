import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { getDb, getPlatformDb } from '@/lib/tenant-db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { scanContentForPII } from '@/lib/dlp';

/**
 * POST /api/collaboration/files/upload
 * multipart/form-data fields:
 *   - file (required, the actual bytes) — max 10 MB
 *   - driveType (personal | project | company)
 *   - projectId?, companyId?, parentId?, description?, watermarkEnabled?
 *
 * REAL byte storage (same architecture as MeetingAttachment):
 *   multipart parse -> base64 data URL -> FileVersion.contentBase64.
 *   FileNode + first FileVersion (versionNumber 1, sizeBytes, mimeType,
 *   SHA-256 checksum) are created in a single transaction.
 *
 * REQ-SEC-EMP-01: DLP scan on file name + description (same as the JSON POST route).
 */
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
// Marker storagePath for bytes kept in the DB (storagePath column is required on FileVersion)
const DB_STORAGE_PATH = 'db:contentBase64';

export async function POST(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'file is required' }, { status: 400 });
    }
    if (!file.name) return NextResponse.json({ error: 'file name is empty' }, { status: 400 });
    if (file.size === 0) return NextResponse.json({ error: `"${file.name}" is empty` }, { status: 400 });
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: `"${file.name}" is larger than the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB)` },
        { status: 413 }
      );
    }

    const driveType = String(form.get('driveType') || 'personal');
    const projectId = (form.get('projectId') as string | null) || null;
    const companyId = (form.get('companyId') as string | null) || null;
    const parentId = (form.get('parentId') as string | null) || null;
    const description = (form.get('description') as string | null) || null;
    const watermarkEnabled = String(form.get('watermarkEnabled') || '') === 'true';

    if (!['personal', 'project', 'company'].includes(driveType)) {
      return NextResponse.json({ error: 'Invalid driveType' }, { status: 400 });
    }
    if (driveType === 'company' && !companyId) {
      return NextResponse.json({ error: 'companyId required for company drive' }, { status: 400 });
    }

    const employee = await db.employee.findFirst({ where: { userId: decoded.userId } });
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

    // ── REQ-SEC-EMP-01: DLP scan on name + description (same pattern as JSON POST) ──
    const dlpContent = `${file.name}\n${description || ''}`;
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
      return NextResponse.json(
        { error: 'File upload blocked by DLP policy', reason: dlpResult.reason },
        { status: 422 }
      );
    }
    if (dlpResult.action === 'flag') {
      dlpScanStatus = 'flagged';
      dlpFlags = JSON.stringify(dlpResult.patterns);
    }

    // ── Read bytes -> base64 data URL (same storage architecture as MeetingAttachment) ──
    const buffer = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || 'application/octet-stream';
    const contentBase64 = `data:${mimeType};base64,${buffer.toString('base64')}`;
    const checksum = createHash('sha256').update(buffer).digest('hex');

    // ── FileNode + first FileVersion in one transaction ──
    const created = await db.$transaction(async (tx) => {
      return tx.fileNode.create({
        data: {
          name: file.name,
          driveType,
          ownerEmployeeId: driveType === 'personal' ? employee.id : null,
          projectId: driveType === 'project' ? projectId : null,
          companyId: driveType === 'company' ? companyId : null,
          parentId: parentId || null,
          nodeType: 'file',
          mimeType,
          sizeBytes: file.size,
          storagePath: DB_STORAGE_PATH,
          currentVersion: 1,
          dlpScanStatus,
          dlpFlags,
          watermarkEnabled,
          description,
          uploadedById: employee.id,
          versions: {
            create: {
              versionNumber: 1,
              sizeBytes: file.size,
              storagePath: DB_STORAGE_PATH,
              contentBase64,
              mimeType,
              checksum,
              uploadedById: employee.id,
              changeLog: 'Initial upload',
              isActive: true,
            },
          },
        },
        // Same include shape as the GET /api/collaboration/files route (+ versions, no bytes)
        include: {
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
        },
      });
    });

    // Log DLP flag if applicable (same as JSON POST route)
    if (dlpResult.action === 'flag') {
      await db.dLPScanLog.create({
        data: {
          sourceType: 'file_upload',
          sourceId: created.id,
          userId: employee.id,
          patterns: JSON.stringify(dlpResult.patterns),
          riskScore: dlpResult.riskScore,
          action: 'flag',
          reasonText: dlpResult.reason,
        },
      });
    }

    return NextResponse.json({ file: created }, { status: 201 });
  } catch (error) {
    console.error('POST file upload error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
