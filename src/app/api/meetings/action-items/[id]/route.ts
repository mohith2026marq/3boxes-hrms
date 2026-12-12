import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch). */
type Ctx = { params: Promise<Record<string, string>> };

export async function PATCH(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'PATCH', ['action-items', p.id]);
}

export async function PUT(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'PUT', ['action-items', p.id]);
}

export async function DELETE(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'DELETE', ['action-items', p.id]);
}
