# Meetings Module Prototype — Main Agent

## Task
Build the fully functional, interactive, responsive Meetings Module prototype
(all screens, shared data model, CRUD, localStorage) matching the approved
HTML prototype + reference screenshots; deliver INSIDE the main HRMS app on
the `main` branch so the repo's Vercel GitHub integration deploys it with
the regular Production build. No separate branches, no separate Vercel
projects.

## Integration (this pass)
- Module mounted at `/meetings/*` in the root app (top-level route group,
  own layout — renders its own approved shell: sidebar + topbar + toasts).
  Login-free for prototype review; also surfaced in the main HRMS sidebar
  under Collaboration → Meetings (navData, reuses `collaboration` moduleKey
  so no role/tenant gating changes).
- `src/lib/meetings/` — shared store + types + seed (dates relative to
  today) + utils. One source of truth; every mutation refreshes KPIs,
  calendar, upcoming list, rooms, minutes, action items on every screen.
- `src/components/meetings/` — module UI components (8 screens' worth:
  dashboard KPIs/calendar/insights, schedule form, book-room, minutes,
  action items, all meetings, all rooms). Room images under `public/rooms/`.
- `src/app/meetings/meetings.css` — the approved design system, ported from
  the standalone prototype and machine-scoped under `.meetings-root` (every
  rule, incl. @media) so nothing leaks into the host Tailwind v4 app, and
  the host's global styles cannot restyle the module. Keyframe renamed
  `mtn-tin` for name-collision safety.
- The earlier standalone `meetings-module/` sub-app (Vercel rootDirectory
  target) was removed: it duplicated this integration and served the
  separate-deployment approach we are not using anymore.
- Cross-module sidebar links inside the module shell now point at the real
  HRMS routes (/dashboard, /modules, /collaboration/*, /docs, /email,
  /notifications, ...).

## Screens
Dashboard (nav + banner + 4 dynamic KPI cards + Upcoming/Quick Actions/
Rooms + calendar + insights), Schedule Meeting, Book Meeting Room,
View Meeting Minutes, Track Action Items, All Meetings, All Meeting Rooms.
Global search + notifications dropdown + Back/Forward nav.

## Result
- One `main` branch; single Production deployment of the repo root builds
  the whole HRMS + the Meetings module at `/meetings`.
