import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';

/* GET /api/ai-interview/invitations/[token] — public, token-gated.
 *
 * The only unauthenticated way to reach an invitation: the candidate opens
 * their unique /interview/<token> link. The response is limited to what the
 * interview screen needs (no list of other candidates, no admin metadata),
 * and the first open is recorded so HR sees when a link was used.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const db = await getDb(req);
  try {
    const { token } = await params;
    if (!token || token.length < 20) {
      return NextResponse.json({ error: 'Invalid invitation link' }, { status: 400 });
    }

    const invitation = await db.interviewInvitation.findUnique({
      where: { invitationToken: token },
      include: { set: { select: { id: true, title: true, roleTitle: true, status: true, enablePreScreening: true } } },
    });

    if (!invitation) {
      return NextResponse.json({ error: 'Invitation not found' }, { status: 404 });
    }

    if (invitation.expiresAt && new Date(invitation.expiresAt) < new Date()) {
      return NextResponse.json({ error: 'This invitation has expired', expired: true }, { status: 410 });
    }

    if (['completed', 'expired', 'bounced'].includes(invitation.status)) {
      return NextResponse.json({ error: `This invitation is ${invitation.status}` }, { status: 410 });
    }

    // Record first open (best-effort — never blocks the candidate)
    if (invitation.status === 'pending' || invitation.status === 'sent') {
      try {
        await db.interviewInvitation.update({
          where: { id: invitation.id },
          data: { status: 'opened', openedAt: new Date() },
        });
      } catch { /* non-critical */ }
    }

    return NextResponse.json({
      data: {
        id: invitation.id,
        setId: invitation.setId,
        candidateName: invitation.candidateName,
        candidateEmail: invitation.candidateEmail,
        status: invitation.status === 'opened' ? 'opened' : invitation.status,
        expiresAt: invitation.expiresAt,
        set: invitation.set,
      },
    });
  } catch (error: unknown) {
    console.error('Invitation token GET error:', error);
    return NextResponse.json({ error: 'Failed to load invitation' }, { status: 500 });
  }
}
