import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch).
 * Meeting Invitations: admin retry of failed invitation emails and
 * cooldown-guarded reminders to non-responders. */
type Ctx = { params: Promise<Record<string, string>> };

export async function POST(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'POST', ['invitations', 'resend']);
}
