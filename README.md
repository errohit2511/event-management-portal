# Event Management Portal

A full-stack event management portal built with Node.js, Express,
TypeScript, PostgreSQL (Prisma ORM), React and Socket.IO.

The portal has two separate areas, like a real product:

- **Website** for normal users — browse published events, open an
  event detail page, create an event with photos and a publish
  schedule, manage your own events.
- **Admin dashboard** for admins — a separate sidebar layout with
  stats, all events (with user and media info), nested categories
  and users. Admins never see the website layout, and normal users
  never see any admin page. Permissions are also enforced on every
  backend API, not just hidden in the UI.

## Features

- **Signup + Login APIs** — anyone can create an account from the
  "Create an account" link on the sign-in screen (full name,
  username, password). Usernames are unique and stored lower-case,
  passwords need at least 8 characters and are bcrypt-hashed, and a
  signup always creates a normal user — never an admin, whatever the
  request claims. Signing up logs the new account in straight away
  with the same session rules as login. Login itself is
  username/password with JWT, and both endpoints are rate limited
  (login 20, signup 10 attempts per 15 minutes per IP).
- **Single login at a time** — if the same account logs in from
  another browser, the previous browser is logged out in real time
  with the message "You have logged in from another browser, so you
  are logged out from here" (Socket.IO). The old token also stops
  working on the very next API call, even if the socket event was
  missed.
- **Create event API** — title, description, category, up to 5
  photos (image validation, 5 MB each) and a publish date/time. The
  event does not appear in the public list until the publish time
  has passed.
- **Timezone support** — publish time is stored in UTC. The list API
  takes the viewer's timezone (`?timezone=America/New_York`) and
  returns the same instant formatted in that zone, so every user
  sees the correct local timing.
- **Event detail page + API** — clicking any event card (website,
  My events, admin table, dashboard) opens a detail page with a
  photo gallery (previous/next, thumbnails, keyboard arrows), the
  category breadcrumb, publish time in the viewer's timezone (with a
  timezone switcher), organiser, full description, a copyable event
  link (`#/event/<id>`, which opens the same event again) and
  related events. A published event is visible to everyone; a
  scheduled or deleted event is visible only to its owner and to
  admins. The public list also supports search, category filtering
  that includes nested subcategories, quick category chips and
  sorting (newest / oldest / title).
- **Edit event API** — owner can edit their own event, admin can
  edit any event (`PUT /api/events/:id`, same validation as create).
  New photos can be added and existing ones removed in the same
  request (`removePhotoIds`); the total stays within 5 photos.
  Moving the publish time to the future hides a published event
  again until that time, and moving it back republishes it.
- **Delete event API** — temporary (soft) delete, and permanent
  delete which needs explicit confirmation (`confirm=true`, sent by
  the UI only after a confirmation dialog). Permanent delete also
  removes the uploaded photo files.
- **Admin dashboard** — stats cards (total / published / not
  published / deleted events, categories, users), recent events,
  and an All Events page with user info, media info and a
  Published / Not published filter. Soft-deleted events can be
  restored.
- **Nested categories** — categories live on a separate dashboard
  page and can be nested inside other categories (self-relation in
  the database, tree built in one query).
- **Validations everywhere** — zod schemas on every write API,
  consistent JSON error responses, security headers (helmet), CORS
  locked to the frontend origin, ESLint on both sides.

## Tech stack

| Layer     | Tech                                       |
|-----------|--------------------------------------------|
| Backend   | Node.js, Express, TypeScript               |
| Database  | PostgreSQL + Prisma ORM                    |
| Auth      | JWT + server-side session id, bcrypt       |
| Real-time | Socket.IO (single-session force logout)    |
| Uploads   | Multer (local `backend/uploads/`)          |
| Frontend  | React, Vite, TypeScript                    |

## How it works

- **Publishing needs no cron job.** "Published" simply means
  `publishAt <= now`. Public queries filter on that, so a scheduled
  event appears by itself at the right moment.
- **Timezone rule:** times are always stored in UTC, together with
  the creator's timezone. Conversion to the viewer's timezone
  happens only when presenting data.
- **Single session:** every login creates a new session id and
  stores it on the user row. The JWT carries that session id, and
  auth middleware rejects any token whose session id is no longer
  the stored one. Socket.IO pushes the real-time logout message to
  the older browser at login time.
- **Soft vs permanent delete:** soft delete sets `deletedAt` (row
  kept, admin can restore). Permanent delete removes the row and
  the photo files, and the API refuses without `confirm=true`.

## Setup

Prerequisites: Node.js 18+ and Docker (for PostgreSQL), or any local
PostgreSQL instance.

### 1. Start the database

Run this from the project root (the folder with `docker-compose.yml`):

```bash
docker compose up -d
```

PostgreSQL starts on `localhost:5432`
(user / password / database: `eventportal` / `eventportal` / `eventportal`).

> No Docker? Create a database in your local PostgreSQL and put its
> connection string in `backend/.env` instead.

### 2. Backend

```bash
cd backend
cp .env.example .env        # adjust DATABASE_URL / JWT_SECRET if needed
npm install
npx prisma generate                   # generates the Prisma client (required before seed/dev)
npx prisma migrate dev --name init   # creates the tables
npm run seed                          # demo users, categories, events
npm run dev                           # API on http://localhost:4000
```

### 3. Frontend (new terminal)

```bash
cd frontend
npm install
npm run dev                 # UI on http://localhost:5173
```

### 4. Demo accounts

| Role  | Username | Password   | Opens                                   |
|-------|----------|------------|-----------------------------------------|
| Admin | `admin`  | `admin123` | Admin dashboard (sidebar layout)        |
| User  | `rohit`  | `user123`  | Website (Events, Create event, My events) |
| User  | `priya`  | `user123`  | Website                                 |

You do not need a demo account to try the portal: click
**Create an account** on the sign-in screen, sign up with any name,
username and password, and you land on the website signed in. New
accounts are always normal users; the admin dashboard is only for
the seeded admin account.

Seed data includes nested categories
(Technology > Conferences > Developer Meetups, Culture > Food
Festivals, Business > Product Launches), five published events and
one scheduled event that stays hidden from the public list until
its publish time — check it in the admin dashboard under
"Not published".

### Testing single login at a time

1. Log in as `admin` in one browser (say Safari).
2. Log in as `admin` again in another browser or an incognito
   window (say Chrome).
3. The first browser immediately shows "You have logged in from
   another browser, so you are logged out from here" and returns to
   the login screen. It works the other way round too.

## API reference

Base URL: `http://localhost:4000`. Authenticated requests send
`Authorization: Bearer <token>`.

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/health` | – | Health check |
| POST | `/api/auth/register` | – | Signup (rate limited). Body: `name`, `username`, `password`, optional `email`, `timezone`. Creates a normal user (never admin), 409 if the username is taken. Returns JWT + sessionId, logged in |
| POST | `/api/auth/login` | – | Login (rate limited). Body: `username`, `password`, optional `timezone`. Returns JWT + sessionId |
| POST | `/api/auth/logout` | user | Logout, clears the active session |
| GET | `/api/auth/me` | user | Current user |
| GET | `/api/events?timezone=&search=&categoryId=&sort=newest\|oldest\|title` | – | Published events only, times in viewer timezone. `categoryId` includes nested subcategories |
| GET | `/api/events/mine?timezone=` | user | Own events in every state |
| GET | `/api/events/:id?timezone=` | – / owner / admin | Event detail with category breadcrumb + related events. Published events are public; scheduled/deleted events only for owner and admin |
| POST | `/api/events` | user | Create event (multipart form: `title`, `description`, `categoryId`, `publishAt` ISO UTC, `timezone`, `photos` up to 5) |
| PUT | `/api/events/:id` | owner/admin | Edit event (same form as create, plus `removePhotoIds` JSON array of existing photo ids to delete; new `photos` are added, total max 5) |
| DELETE | `/api/events/:id?mode=soft` | owner/admin | Temporary delete |
| DELETE | `/api/events/:id?mode=permanent&confirm=true` | owner/admin | Permanent delete (row + photo files) |
| POST | `/api/events/:id/restore` | admin | Restore a soft-deleted event |
| GET | `/api/events/admin?filter=all\|published\|unpublished&timezone=` | admin | All events with user + media info |
| GET | `/api/admin/stats` | admin | Dashboard counts + recent events |
| GET | `/api/admin/users` | admin | All users with event counts |
| GET | `/api/categories` | – | Nested category tree with event counts |
| POST | `/api/categories` | admin | Add category (`parentId` for nesting) |
| DELETE | `/api/categories/:id` | admin | Delete category (blocked while its subtree has events) |

Errors are JSON: `{ "error": "message" }` with a proper HTTP status
(400 validation, 401 auth, 403 forbidden, 404 not found, 409 conflict).

## Tests

With the backend running and seed data loaded:

```bash
cd backend
npm run test:smoke
```

33 checks: signup validation, duplicate username, signup can
never create an admin, new user creates an event and is blocked
from admin APIs, login validation, wrong password, nested category
create, event create with multiple photos, future event hidden from
the public list, timezone conversion, admin published/unpublished
filters, event detail visibility (published public, scheduled
owner/admin only), parent-category filter including subcategories,
sort validation, single-session logout (old token rejected), soft
delete, permanent delete confirmation.

Lint and type checks:

```bash
cd backend && npx tsc --noEmit && npm run lint
cd frontend && npm run build && npm run lint
```

## Project structure

```
event-management-portal/
  docker-compose.yml          PostgreSQL for local development
  backend/
    prisma/schema.prisma      User, Category (nested), Event, EventPhoto
    prisma/seed.ts            Demo users, categories, events
    seed-assets/              Seed event photos (SVG)
    src/index.ts              Express + Socket.IO server, error handling
    src/routes/auth.ts        Signup, login, logout, current user
    src/routes/events.ts      Event CRUD, publish filter, timezone list
    src/routes/admin.ts       Dashboard stats, users (admin only)
    src/routes/categories.ts  Nested category tree (admin writes)
    src/middleware/auth.ts    JWT + single-session + role checks
    src/lib/socket.ts         Real-time force-logout
    src/lib/timezone.ts       UTC storage, viewer-timezone formatting
    scripts/smoke-test.mjs    API smoke test
  frontend/
    src/App.tsx               Sign in / sign up, website layout, admin layout
    src/api.ts                API client, types, photo URL helper
    src/components/ui.tsx     Loading, empty, alerts, confirm dialog
    src/pages/                Events, Event detail, Create/Edit event,
                              My events (website); Dashboard, All events,
                              Categories, Users (admin)
    src/components/EventCard.tsx  Clickable event card (grid + related)
```

## Notes

- The database is created by `npx prisma migrate dev` and filled by
  `npm run seed`, so no separate database dump is needed — code zip
  plus the setup commands above reproduce the full system. Run
  `npx prisma generate` before `npm run seed` / `npm run dev`,
  otherwise Prisma reports that the client did not initialize.
- Uploaded photos are stored in `backend/uploads/` and served from
  `/uploads/...`. Seed photos are served from `/seed-assets/...`.
- Change `JWT_SECRET` in `backend/.env` before any real deployment,
  and set `CLIENT_URL` to the deployed frontend origin.
