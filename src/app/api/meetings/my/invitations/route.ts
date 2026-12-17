import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch).
 * Employee-Side Meetings: respond (RSVP) to my own invitation. */
type Ctx = { params: Promise<Record<string, string>> };

export async function POST(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'POST', ['my', 'invitations']);
}
