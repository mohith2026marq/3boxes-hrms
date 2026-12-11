import { NextRequest, NextResponse } from 'next/server';
import { getDb, getPlatformDb } from '@/lib/tenant-db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { sendEmail } from '@/lib/email-sender';
import { sendEmail as sendGlobalEmail } from '@/lib/email';
import { withSchemaSync } from '@/lib/schema-sync';

/** GET /api/email?folder=inbox&page=1&limit=50 */
export async function GET(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    await withSchemaSync(() => Promise.resolve());
    const { searchParams } = new URL(request.url);
    const folder = searchParams.get('folder') || 'inbox';
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = Math.min(parseInt(searchParams.get('limit') || '50', 10), 200);
    const search = searchParams.get('search');

    const employee = await db.employee.findFirst({ where: { userId: decoded.userId as string } });
    if (!employee) return NextResponse.json({ emails: [], total: 0 });

    // Per-recipient scoping (kept in AND so the search OR below can't clobber it):
    //  - sent/drafts → authored by this employee (senderId)
    //  - everything else → addressed to this employee (toEmployeeId) OR shared/legacy rows (null)
    const where: Record<string, unknown> = { isActive: true };
    if (folder === 'sent' || folder === 'drafts') {
      where.senderId = employee.id;
      where.folder = folder;
    } else if (folder === 'starred') {
      where.isStarred = true;
      where.AND = [{ OR: [{ toEmployeeId: employee.id }, { toEmployeeId: null }] }];
    } else {
      where.folder = folder;
      where.AND = [{ OR: [{ toEmployeeId: employee.id }, { toEmployeeId: null }] }];
    }
    if (search) {
      where.OR = [
        { subject: { contains: search, mode: 'insensitive' } },
        { body: { contains: search, mode: 'insensitive' } },
        { fromName: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [emails, total] = await Promise.all([
      db.emailMessage.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          sender: { select: { id: true, firstName: true, lastName: true, avatar: true } },
        },
      }),
      db.emailMessage.count({ where }),
    ]);

    // Parse JSON fields
    const parsed = emails.map(e => ({
      ...e,
      toAddresses: JSON.parse(e.toAddresses || '[]'),
      ccAddresses: e.ccAddresses ? JSON.parse(e.ccAddresses) : [],
      bccAddresses: e.bccAddresses ? JSON.parse(e.bccAddresses) : [],
      attachments: e.attachments ? JSON.parse(e.attachments) : [],
      labels: e.labels ? JSON.parse(e.labels) : [],
    }));

    return NextResponse.json({ emails: parsed, total });
  } catch (error) {
    console.error('GET email error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** POST /api/email — Send or draft email (with real SMTP delivery) */
export async function POST(request: NextRequest) {
  const db = await getDb(request);
  const platformDb = getPlatformDb();
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const body = await request.json();
    const { subject, body: emailBody, toAddresses, ccAddresses, bccAddresses, folder = 'sent', hasAttachments = false, attachments, labels, priority = 'normal', threadId, repliedToId, companyId } = body;

    if (!subject || !emailBody || !toAddresses) {
      return NextResponse.json({ error: 'subject, body, and toAddresses are required' }, { status: 400 });
    }

    const employee = await db.employee.findFirst({ where: { userId: decoded.userId as string } });
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

    // ─── Save to database first ───
    const email = await db.emailMessage.create({
      data: {
        subject,
        body: emailBody,
        fromAddress: employee.email,
        fromName: `${employee.firstName} ${employee.lastName}`,
        toAddresses: JSON.stringify(toAddresses),
        ccAddresses: ccAddresses ? JSON.stringify(ccAddresses) : null,
        bccAddresses: bccAddresses ? JSON.stringify(bccAddresses) : null,
        folder,
        hasAttachments,
        attachments: attachments ? JSON.stringify(attachments) : null,
        labels: labels ? JSON.stringify(labels) : null,
        senderId: employee.id,
        threadId,
        repliedToId,
        priority,
        companyId: companyId || employee.companyId || null,
      },
    });

    // ─── Actually send the email via SMTP if folder is 'sent' ───
    let sendResult: { success: boolean; error?: string; provider?: string; messageId?: string } | null = null;

    if (folder === 'sent') {
      try {
        // Resolve tenant for SMTP settings
        const tenantSlug = request.headers.get('x-tenant-slug');
        let tenantId: string | null = null;
        if (tenantSlug) {
          const tenant = await platformDb.tenant.findUnique({ where: { slug: tenantSlug } });
          if (tenant) tenantId = tenant.id;
        }
        const user = await platformDb.user.findUnique({ where: { id: decoded.userId as string } });
        if (!tenantId && user?.tenantId) tenantId = user.tenantId;

        if (tenantId) {
          const settings = await db.collaborationSettings.findUnique({ where: { tenantId } });
          const htmlBody = emailBody.includes('<') && emailBody.includes('>')
            ? emailBody
            : emailBody.replace(/\n/g, '<br/>');

          if (settings && settings.emailIntegrationEnabled) {
            sendResult = await sendEmail(settings, {
              to: Array.isArray(toAddresses) ? toAddresses : [toAddresses],
              cc: ccAddresses ? (Array.isArray(ccAddresses) ? ccAddresses : [ccAddresses]) : undefined,
              bcc: bccAddresses ? (Array.isArray(bccAddresses) ? bccAddresses : [bccAddresses]) : undefined,
              subject,
              html: htmlBody,
              text: emailBody,
              fromName: `${employee.firstName} ${employee.lastName}`,
              fromAddress: employee.email,
            });
          }

          // Tenant SMTP disabled/misconfigured/failed → global sender fallback
          // (same chain the notification center uses, e.g. Resend when configured)
          if (!sendResult || !sendResult.success) {
            const tenantError = sendResult?.error || 'Email integration not enabled or not configured. Configure SMTP in Settings.';
            const globalRes = await sendGlobalEmail({
              to: Array.isArray(toAddresses) ? toAddresses : [toAddresses],
              subject,
              html: htmlBody,
            });
            sendResult = globalRes.success
              ? { success: true, provider: 'resend-global', messageId: (globalRes as { messageId?: string }).messageId }
              : { success: false, error: `${tenantError}; global fallback: ${globalRes.error || 'send failed'}`, provider: 'resend-global' };
          }
        } else {
          sendResult = { success: false, error: 'Tenant not found for SMTP configuration.', provider: 'none' };
        }
      } catch (smtpError: any) {
        console.error('SMTP send error:', smtpError);
        sendResult = { success: false, error: smtpError.message || 'SMTP send failed', provider: 'smtp' };
      }
    }

    return NextResponse.json({
      email,
      sent: folder === 'sent' ? sendResult : undefined,
    }, { status: 201 });
  } catch (error) {
    console.error('POST email error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** PATCH /api/email — Update email (read, star, move folder) */
export async function PATCH(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const body = await request.json();
    const { id, ...updates } = body;
    if (!id) return NextResponse.json({ error: 'Email id is required' }, { status: 400 });

    // Field whitelist — only client-toggleable email fields; everything else
    // (sender, thread, priority, recipients…) is server-owned.
    const data: Record<string, unknown> = {};
    if (updates.isRead !== undefined) data.isRead = Boolean(updates.isRead);
    if (updates.isStarred !== undefined) data.isStarred = Boolean(updates.isStarred);
    if (typeof updates.folder === 'string' && ['inbox', 'sent', 'drafts', 'starred', 'archive', 'trash'].includes(updates.folder)) data.folder = updates.folder;
    if (updates.labels !== undefined) data.labels = JSON.stringify(updates.labels);

    const email = await db.emailMessage.update({ where: { id }, data });
    return NextResponse.json({ email });
  } catch (error) {
    console.error('PATCH email error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** DELETE /api/email?id=xxx */
export async function DELETE(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Email id is required' }, { status: 400 });

    const email = await db.emailMessage.update({ where: { id }, data: { folder: 'trash' } });
    return NextResponse.json({ email });
  } catch (error) {
    console.error('DELETE email error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
