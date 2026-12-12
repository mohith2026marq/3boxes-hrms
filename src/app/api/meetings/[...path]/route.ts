import { NextResponse } from 'next/server';
import { meetingsDispatch, meetingsCorsHeaders } from '@/lib/meetings/api';

/**
 * Catch-all fallback for /api/meetings/* — the implementation lives in
 * src/lib/meetings/api.ts and is shared with the literal route files
 * (state, meetings, bookings, minutes, action-items, rooms, attachments, me),
 * which exist because some Vercel build configurations do not route
 * catch-all segments reliably (production-domain /_not-found bug).
 */
type Ctx = { params: Promise<{ path?: string[] }> };

export async function OPTIONS() {
  return NextResponse.json({}, { headers: meetingsCorsHeaders });
}
export async function GET(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return meetingsDispatch(request, 'GET', path || []);
}
export async function POST(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return meetingsDispatch(request, 'POST', path || []);
}
export async function PATCH(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return meetingsDispatch(request, 'PATCH', path || []);
}
export async function PUT(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return meetingsDispatch(request, 'PUT', path || []);
}
export async function DELETE(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return meetingsDispatch(request, 'DELETE', path || []);
}
