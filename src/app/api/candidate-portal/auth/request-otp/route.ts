/**
 * Candidate Portal — Request OTP (REQ-ATS-04)
 *
 * POST /api/candidate-portal/auth/request-otp
 *   body: { email }
 *
 * Generates a 6-digit OTP, stores its bcrypt hash on CandidatePortalUser and
 * DELIVERS IT BY EMAIL through the template-driven sender (Notification
 * Center → recruitment.candidate.portal_otp), exactly like the registration
 * flow does.
 *
 * Reported issue fixed here: the login / resend-OTP flow never attempted real
 * delivery — it always returned the OTP in the response, so the UI showed a
 * "Demo mode" dummy code and no email ever left the server even though the
 * SMTP / Resend details were fully configured. Now the same delivery path as
 * /auth/register is used (global sender first: Resend / env SMTP), and the
 * OTP is surfaced in the response ONLY when every real provider fails, so a
 * candidate is never stranded mid-flow.
 */
import { NextResponse } from 'next/server';
import { getDb, getTenantSlugFromRequest, getPlatformDb } from '@/lib/tenant-db';
import { hashPassword } from '@/lib/auth';
import { sendConfiguredEmail } from '@/lib/configured-email';
import { randomInt } from 'crypto';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: CORS });
}

export async function POST(request: Request) {
  const db = await getDb(request);
  try {
    const body = await request.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Valid email is required' }, { status: 400, headers: CORS });
    }

    // Candidate OTP is an authentication flow, not an open registration flow.
    // Only an existing portal account or a previously submitted application may
    // request an OTP. This prevents arbitrary email addresses from creating a
    // candidate portal account and gaining access before applying.
    const apps = await db.jobApplication.findFirst({
      where: { candidateEmail: email },
      select: { candidateName: true },
    });
    const existingPortalUser = await db.candidatePortalUser.findUnique({
      where: { candidateEmail: email },
      select: { id: true, candidateName: true, passwordHash: true, magicToken: true },
    });
    if (existingPortalUser?.magicToken && !existingPortalUser.passwordHash) {
      return NextResponse.json({ error: 'Finish verifying your email before signing in.', code: 'EMAIL_VERIFICATION_REQUIRED' }, { status: 403, headers: CORS });
    }
    if (!apps && !existingPortalUser) {
      return NextResponse.json(
        { error: 'No candidate account or application found for this email. Please apply for a job first.', code: 'CANDIDATE_NOT_FOUND' },
        { status: 404, headers: CORS },
      );
    }

    const candidateName = apps?.candidateName || existingPortalUser?.candidateName || email.split('@')[0];

    const otp = String(randomInt(100000, 999999));
    const otpHash = await hashPassword(otp);
    const otpExpiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    await db.candidatePortalUser.upsert({
      where: { candidateEmail: email },
      create: {
        candidateEmail: email,
        candidateName,
        currentOtpHash: otpHash,
        otpExpiresAt,
      },
      update: {
        currentOtpHash: otpHash,
        otpExpiresAt,
      },
    });

    // ─── Real email delivery (template-driven, admin-editable in the
    // Notification Center). Tenant resolution mirrors /auth/register:
    // x-tenant-slug header → platform tenant id (empty id is safe —
    // resolveTemplate falls back to the global default template).
    let tenantId = '';
    try {
      const slug = await getTenantSlugFromRequest(request);
      if (slug) {
        tenantId = (await getPlatformDb().tenant.findUnique({ where: { slug }, select: { id: true } }))?.id || '';
      }
    } catch { /* tenant resolution best-effort — global template fallback applies */ }

    const delivery = await sendConfiguredEmail({
      db, tenantId,
      module: 'recruitment', eventKey: 'recruitment.candidate.portal_otp',
      to: email,
      toName: candidateName || undefined,
      vars: { Candidate_Name: candidateName || 'Candidate', OTP_Code: otp, Expiry_Minutes: '15' },
      entityType: 'candidate_portal', entityId: email,
      status: 'info',
    });
    console.log(`[RequestOtpRoute] delivery=${JSON.stringify(delivery)}`);

    if (!delivery.sent) {
      // Deliverability fallback: in non-production environments, surface the
      // code in the UI so candidates are not dead-ended while email providers
      // are still being configured. In production the OTP is never leaked in
      // the API response — the candidate is told delivery failed and support
      // can re-trigger once the provider is fixed.
      if (process.env.NODE_ENV === 'production') {
        console.warn(`[RequestOtpRoute] email delivery failed in production — OTP not exposed. error=${delivery.error || delivery.skipped || 'unknown'}`);
        return NextResponse.json({
          ok: false,
          message: 'Email delivery is temporarily unavailable. Please retry in a few minutes or contact support.',
          deliveryFailed: true,
          expiresIn: 900,
        }, { status: 502, headers: CORS });
      }
      console.warn(`[RequestOtpRoute] email delivery failed — returning in-UI fallback code (non-production). error=${delivery.error || delivery.skipped || 'unknown'}`);
      return NextResponse.json({
        ok: true,
        message: 'Email delivery is temporarily unavailable — use the verification code shown on screen.',
        deliveryFailed: true,
        devOtp: otp,
        expiresIn: 900,
      }, { headers: CORS });
    }

    return NextResponse.json({
      ok: true,
      message: 'OTP sent — check your email.',
      expiresIn: 900,
    }, { headers: CORS });
  } catch (e: unknown) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500, headers: CORS });
  }
}
