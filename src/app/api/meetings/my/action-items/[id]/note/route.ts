import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch).
 * Employee-Side Meetings: append a progress note to my own action item. */
type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'POST', ['my', 'action-items', p.id, 'note']);
}
