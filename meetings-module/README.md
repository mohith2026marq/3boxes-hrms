# 3Boxes HRMS — Meetings Module (Prototype)

A fully functional, interactive and responsive Meetings Module for the 3Boxes HRMS
application, built to match the approved HTML prototype and reference screenshots.

This folder is a **self-contained Next.js app** that also builds and deploys on its
own (Vercel project root directory: `meetings-module/`), so the prototype can be
reviewed live before the screens are folded into the authenticated main HRMS app.

## Screens

| Route | Screen |
| --- | --- |
| `/` | Main HRMS dashboard (logo link target, module overview) |
| `/meetings` | Meetings Dashboard — banner, KPI cards, upcoming meetings, quick actions, meeting rooms, calendar (Day/Week/Month/Year), today's panel, meeting insights |
| `/meetings/schedule` | Schedule Meeting — validated form, suggested slots, room availability check |
| `/meetings/all` | All Meetings — search, date-range / status / type filters, view, edit, reschedule, cancel, delete, join |
| `/meetings/rooms` | All Meeting Rooms — every room, live availability, details, booking history |
| `/meetings/book-room` | Book Meeting Room — filters, room grid, booking form with overlap prevention, reservations list with edit/cancel |
| `/meetings/minutes` | View Meeting Minutes — list + detail with tabs, create/edit minutes, attachments, download |
| `/meetings/actions` | Track Action Items — stat cards, filters, table with status transitions, progress ring, upcoming deadlines, analytics |

## Shared data model (one source of truth)

All screens read and write through **one central store** (`src/lib/store.ts`)
persisted to `localStorage`:

- `src/lib/types.ts` — the typed data model (meetings, rooms, bookings, minutes,
  action items, employees, attendance)
- `src/lib/seed.ts` — realistic sample data (dates are generated relative to
  *today*, so KPIs, the calendar and the today-panel are always meaningful)
- `src/lib/store.ts` — CRUD + business rules (room conflict prevention,
  duplicate checks, attendance bookkeeping)
- `src/components/DataProvider.tsx` — bridges the store into React; every
  mutation re-renders all screens, so the dashboard, calendar, KPI cards and
  sub-screens always stay consistent

Because every mutation goes through the store, changes made anywhere (schedule,
book, minutes, action items) are reflected everywhere immediately — KPI values
are always computed, never hardcoded.

## Backend integration path

The store exposes a narrow method-based API (`createMeeting`, `updateMeeting`,
`createBooking`, `createMinutes`, `createActionItem`, …). When the real backend
is ready, replace the localStorage implementation inside `store.ts` with fetch
calls to REST endpoints that serve the same shapes from `src/lib/types.ts` —
no screen or component needs rewriting.

Honest prototype boundaries (on purpose): external video conferencing, email
invitations and push notifications are **not** connected — the UI states this
where relevant. Downloads (minutes, CSV report) are generated client-side.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript — matching the existing
3Boxes HRMS repository, so the screens can be dropped into the main app after
review.

## Run

```bash
npm run dev   # http://localhost:3000
npm run build && npm run start   # production
```

A "Reset demo data" link sits at the bottom of the sidebar to restore the
original sample dataset at any time.

## Verified

- Production build (all 9 routes prerender, TypeScript clean)
- Responsive: no horizontal overflow at 390 / 820 / 1440 px on every screen
- Shared store: creating a meeting on the Schedule screen updates the dashboard
  KPIs, calendar, upcoming list and room availability immediately
- Browser Back / Forward navigation, global search, notifications dropdown
