import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/tenant-db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

/** GET /api/calendar?month=2026-08&companyId=xxx */
export async function GET(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const month = searchParams.get('month'); // e.g. "2026-08"
    const companyId = searchParams.get('companyId');

    const employee = await db.employee.findFirst({ where: { userId: decoded.userId as string } });
    if (!employee) return NextResponse.json({ events: [] });

    const where: Record<string, unknown> = { isActive: true };
    if (companyId) where.companyId = companyId;

    if (month) {
      const [y, m] = month.split('-').map(Number);
      const start = new Date(y, m - 1, 1);
      const end = new Date(y, m, 0, 23, 59, 59);
      where.startDateTime = { gte: start, lte: end };
    }

    const events = await db.calendarEvent.findMany({
      where,
      orderBy: { startDateTime: 'asc' },
      include: {
        creator: { select: { id: true, firstName: true, lastName: true, avatar: true } },
      },
    });

    /* ── Meeting-derived events (Employee-Side Meetings integration) ──
     * Every non-cancelled meeting the caller participates in is materialized
     * as a read-only calendar event, derived LIVE from the meetings tables —
     * admin reschedules / cancellations / participant changes are always in
     * sync and duplicates are impossible (single source of truth, no mirror
     * rows). Virtual ids `meeting-<id>` are protected by PATCH/DELETE below. */
    try {
      const meetings = (await db.meeting.findMany({
        where: companyId ? { companyId } : {},
      })) as unknown as Record<string, unknown>[];
      const parseIds = (raw: unknown): string[] => {
        try {
          const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
          return Array.isArray(v) ? v.map(String) : [];
        } catch {
          return [];
        }
      };
      const myMeetings = meetings.filter((m) => {
        const pids = parseIds(m.participants);
        return pids.includes(employee.id) || String(m.organizerId || '') === employee.id;
      });
      const rooms = (await db.meetingRoom.findMany()) as unknown as Record<string, unknown>[];
      const roomName = (roomId: unknown): string | null => {
        const r = rooms.find((x) => String(x.id) === String(roomId));
        return r ? String(r.name) : null;
      };
      const meetingEvents = myMeetings
        .filter((m) => String(m.status || 'scheduled') !== 'cancelled')
        .map((m) => {
          const dateStr = new Date(m.date as Date).toISOString().slice(0, 10);
          const room = roomName(m.roomId);
          return {
            id: `meeting-${m.id}`,
            title: String(m.title),
            description: (m.description as string) || (m.agenda as string) || '',
            eventType: 'meeting',
            startDateTime: `${dateStr}T${m.startTime}:00`,
            endDateTime: `${dateStr}T${m.endTime}:00`,
            isAllDay: false,
            location: m.meetingLink ? (room ? `${room} · Online` : 'Online') : room || 'Meeting Room',
            color: '#3b82f6',
            createdBy: (m.organizerId as string) || employee.id,
            companyId: (m.companyId as string) || null,
            attendees: (m.participants as string) || null, // JSON array of employee ids — same convention as CalendarEvent
            recurrence: null,
            isPublic: false,
            isActive: true,
            source: 'meeting', // derived from the Meetings module — read-only on the calendar
            meetingId: String(m.id),
          };
        })
        .filter((ev) => !month || ev.startDateTime.startsWith(`${month}-`));
      return NextResponse.json({ events: [...events, ...meetingEvents] });
    } catch (err) {
      console.error('GET calendar meeting-merge error (non-fatal):', err);
    }

    return NextResponse.json({ events });
  } catch (error) {
    console.error('GET calendar error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** POST /api/calendar — Create event */
export async function POST(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const body = await request.json();
    const { title, description, eventType = 'meeting', startDateTime, endDateTime, isAllDay = false, location, color, companyId, attendees, recurrence, isPublic = true } = body;

    if (!title || !startDateTime || !endDateTime) {
      return NextResponse.json({ error: 'title, startDateTime, and endDateTime are required' }, { status: 400 });
    }

    const employee = await db.employee.findFirst({ where: { userId: decoded.userId as string } });
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

    const event = await db.calendarEvent.create({
      data: {
        title,
        description,
        eventType,
        startDateTime: new Date(startDateTime),
        endDateTime: new Date(endDateTime),
        isAllDay,
        location,
        color,
        createdBy: employee.id,
        companyId: companyId || employee.companyId || null,
        attendees: attendees ? JSON.stringify(attendees) : null,
        recurrence: recurrence ? JSON.stringify(recurrence) : null,
        isPublic,
      },
    });

    return NextResponse.json({ event }, { status: 201 });
  } catch (error) {
    console.error('POST calendar error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** PATCH /api/calendar — Update event */
export async function PATCH(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const body = await request.json();
    const { id, ...updates } = body;
    if (!id) return NextResponse.json({ error: 'Event id is required' }, { status: 400 });
    /* Meeting-derived events are managed from the Meetings module only. */
    if (String(id).startsWith('meeting-')) {
      return NextResponse.json({ error: 'Meeting-derived calendar events are managed from the Meetings module.' }, { status: 400 });
    }

    if (updates.startDateTime) updates.startDateTime = new Date(updates.startDateTime);
    if (updates.endDateTime) updates.endDateTime = new Date(updates.endDateTime);
    if (updates.attendees) updates.attendees = JSON.stringify(updates.attendees);
    if (updates.recurrence) updates.recurrence = JSON.stringify(updates.recurrence);

    const event = await db.calendarEvent.update({ where: { id }, data: updates });
    return NextResponse.json({ event });
  } catch (error) {
    console.error('PATCH calendar error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** DELETE /api/calendar?id=xxx */
export async function DELETE(request: NextRequest) {
  const db = await getDb(request);
  try {
    const token = getTokenFromHeaders(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Event id is required' }, { status: 400 });
    /* Meeting-derived events are managed from the Meetings module only. */
    if (String(id).startsWith('meeting-')) {
      return NextResponse.json({ error: 'Meeting-derived calendar events are managed from the Meetings module.' }, { status: 400 });
    }

    const event = await db.calendarEvent.update({ where: { id }, data: { isActive: false } });
    return NextResponse.json({ event });
  } catch (error) {
    console.error('DELETE calendar error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
