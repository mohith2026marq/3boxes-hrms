import { meetingsDispatch } from '@/lib/meetings/api';

/* Literal route — see src/lib/meetings/api.ts (shared dispatch).
 * Employee-Side Meeting Minutes: submit my own minutes for a meeting I
 * attend. Multiple employees each store an independent submission for the
 * same meeting; every submission becomes visible on the Admin Meeting
 * Minutes page (data sharing through the same MeetingMinutes table). */
export async function POST(request: Request) {
  return meetingsDispatch(request, 'POST', ['my', 'minutes']);
}
