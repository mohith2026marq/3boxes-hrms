import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch). */
type Ctx = { params: Promise<Record<string, string>> };

export async function GET(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'GET', ['attachments', p.id]);
}

export async function PUT(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'PUT', ['attachments', p.id]);
}

export async function DELETE(request: Request, ctx: Ctx) {
  const p = await ctx.params;
  return meetingsDispatch(request, 'DELETE', ['attachments', p.id]);
}
