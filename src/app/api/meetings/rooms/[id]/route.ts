import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch). */
type Ctx = { params: Promise<Record<string, string>> };

export async function PATCH(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'PATCH', ['rooms', p.id]);
}

export async function PUT(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'PUT', ['rooms', p.id]);
}

export async function DELETE(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'DELETE', ['rooms', p.id]);
}
