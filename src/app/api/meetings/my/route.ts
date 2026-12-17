import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch).
 * Employee-Side Meetings: the signed-in employee's scoped snapshot. */
type Ctx = { params: Promise<Record<string, string>> };

export async function GET(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'GET', ['my', 'state']);
}
