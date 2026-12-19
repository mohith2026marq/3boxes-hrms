import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch).
 * Employee-Side Meeting Minutes: edit (PATCH) or delete (DELETE) my OWN
 * minutes submission only — ownership is enforced server-side on every
 * call, never by hiding buttons in the frontend. */
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'PATCH', ['my', 'minutes', p.id]);
}

export async function DELETE(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'DELETE', ['my', 'minutes', p.id]);
}
