import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch). */
type Ctx = { params: Promise<Record<string, string>> };

export async function POST(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'POST', ['action-items', p.id, 'status']);
}
