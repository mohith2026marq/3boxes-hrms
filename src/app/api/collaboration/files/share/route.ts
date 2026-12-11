import { NextRequest, NextResponse } from 'next/server';
import { getDb, getPlatformDb } from '@/lib/tenant-db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

/**
 * GET /api/collaboration/files/share?shareUrl=<token-or-path>
 *
 * Public resolver for FileShareLink rows (created by the real POST
 * /api/collaboration/files/[id]/share endpoint, which inserts a
 * FileShareLink with a random shareUrl token like "/s/<32-hex>").
 *
 * Returns share metadata only — NO file bytes:
 *   { share: { fileName, nodeType, sizeBytes, mimeType, expiresAt,
 *             downloadEnabled, watermarkEnabled, shareType,
 *             accessCount, lastAccessedAt, createdBy } }
 *
 * - Accepts either the raw token ("<32-hex>") or the stored value ("/s/<hex>").
 * - Expired links resolve to 410 Gone.
 * - Increments accessCount / lastAccessedAt (the model tracks access).
 * - Auth optional: works for anonymous resolution when the request carries
 *   tenant routing (x-tenant-slug header); a valid Bearer token also routes.
 */
export async function GET(request: NextRequest) {
  const db = await getDb(request);
  try {
    const { searchParams } = new URL(request.url);
    const shareUrlRaw = searchParams.get('shareUrl');
    if (!shareUrlRaw) return NextResponse.json({ error: 'shareUrl is required' }, { status: 400 });

    // Accept both the raw token and the stored "/s/<token>" value
    const shareUrl = shareUrlRaw.startsWith('/s/') ? shareUrlRaw : `/s/${shareUrlRaw}`;

    // Try to authenticate (optional — public resolution is allowed)
    const token = getTokenFromHeaders(request);
    if (token) {
      const decoded = await verifyToken(token);
      if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    const shareLink = await db.fileShareLink.findUnique({ where: { shareUrl } });
    if (!shareLink) return NextResponse.json({ error: 'Share link not found' }, { status: 404 });

    if (shareLink.expiresAt && shareLink.expiresAt.getTime() < Date.now()) {
      return NextResponse.json({ error: 'This share link has expired' }, { status: 410 });
    }

    const file = await db.fileNode.findUnique({ where: { id: shareLink.fileId } });
    if (!file || !file.isActive) {
      return NextResponse.json({ error: 'The shared file is no longer available' }, { status: 404 });
    }

    const creator = await db.employee.findUnique({
      where: { id: shareLink.createdBy },
      select: { id: true, firstName: true, lastName: true, avatar: true },
    });

    // The model tracks access (accessCount / lastAccessedAt)
    await db.fileShareLink.update({
      where: { id: shareLink.id },
      data: { accessCount: { increment: 1 }, lastAccessedAt: new Date() },
    }).catch(() => {});

    return NextResponse.json({
      share: {
        id: shareLink.id,
        fileId: shareLink.fileId,
        fileName: file.name,
        nodeType: file.nodeType,
        sizeBytes: file.sizeBytes,
        mimeType: file.mimeType,
        shareType: shareLink.shareType,
        expiresAt: shareLink.expiresAt,
        downloadEnabled: shareLink.downloadEnabled,
        watermarkEnabled: shareLink.watermarkEnabled,
        accessCount: shareLink.accessCount + 1,
        lastAccessedAt: new Date().toISOString(),
        createdBy: creator
          ? { id: creator.id, name: `${creator.firstName} ${creator.lastName}` }
          : null,
      },
    });
  } catch (error) {
    console.error('GET file share resolve error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
