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
  username, password, and a role picked from a dropdown).
  Usernames are unique and stored lower-case, passwords need at
  least 8 characters and are bcrypt-hashed. The dropdown only
  lists roles the admin has opened for signup, and the server
  checks that again: asking for the Admin role at signup, by id or
  by name, is refused. Nobody can sign themselves up as an admin.
  Signing up logs the new account in straight away with the same
  session rules as login. Login itself is username/password with
  JWT, and both endpoints are rate limited (login 20, signup 10
  attempts per 15 minutes per IP).
- **Roles, controlled by the admin** — roles live in their own
  table (name, slug, admin dashboard access, shown on signup or
  not). Seed creates Admin and User. From the admin Roles page an
  admin can add roles like Organizer or Manager, edit them, and
  delete a role once nobody has it. Two rules cannot be changed:
  a role with admin dashboard access never shows on the signup
  form, and the Admin role cannot be deleted or lose its access.
  The dashboard opens on the role's admin flag, not its name, so a
  new role given admin access gets the dashboard and one without
  it gets the website. When an admin adds or edits a user, every
  role is in the dropdown, Admin included, because the admin is
  giving that role.
- **Single login at a time** — if the same account logs in from
  another browser, the previous browser is logged out in real time
  with the message "You have logged in from another browser, so you
  are logged out from here" (Socket.IO). The old token also stops
  working on the very next API call, even if the socket event was
  missed.
- **Create event API** — title, description, category, up to 5
  photos (image validation, 5 MB each) and a publish date/time. The
  form offers two clear choices: Publish now, which puts the event
  in the public list straight away, and Schedule for later, which
  keeps it hidden until the picked time. The event does not appear
  in the public list until the publish time has passed. A scheduled
  event also has a Publish button outside the row menu in My
  events, the admin All Events list and Recent events, so it takes
  one click. A published event has an Unpublish button in the same
  place. Delete actions stay inside the three dot menu. Only the
  owner or an admin can publish or unpublish.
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
  admins. The public list also supports search and category
  filtering. Top level categories sit in one scrolling chip row.
  Picking one opens its subcategories in a second row underneath,
  so the relationship is clear without tree symbols on the chips.
  The picked chips are filled in accent colour with a tick. Sorting
  (newest / oldest / title), a result count, and a Clear filters
  button whenever a filter is on are also included.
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
- **Event photos**: seed events carry cover photos from
  `backend/seed-assets`, uploads are served from `backend/uploads`.
  Running the seed again also repairs seed photo paths on an older
  database. An event with no photo, or a photo file that is
  missing, shows a solid colour cover with the first letter of the
  title and its category instead of a broken image. The cover image
  stays hidden until it has loaded, so missing files do not flash
  broken image icons or alt text on the card.
- **Audit log**: every important action is recorded: login,
  signup, event create, edit, publish, unpublish, delete, restore,
  category add, edit and delete, user add, edit, role change and
  delete, and role add, edit and delete. Each record keeps who did
  it (name and username at that time), what they did, which thing
  it was, the old and new value where that matters, IP address,
  browser and time. The admin sidebar has an Audit menu with sub
  menus for All activity, Events, Users, Categories, Roles and
  Login, plus search, action and date filters. A signup shows in
  both Users and Login, because a new account is a user being
  created. Only admins can
  see it, and writing the audit record never blocks the real work.
- **Admin dashboard** — stats cards (total / published / not
  published / deleted events, categories, users) that open the
  matching list when clicked, with the same filter the number
  counted, recent events,
  and an All Events page with user info, media info and a
  Published / Not published filter. Soft-deleted events can be
  restored. On the Users page an admin can add a user, edit a name
  or role (USER or ADMIN) and delete an account. An admin cannot
  delete their own account or change their own role, the last admin
  cannot be removed, and a user who has created events cannot be
  deleted until those events are gone, so events never lose their
  owner. Changing a role signs that user out, so the old login
  stops working and they sign in again with the new role.
- **Nested categories** — categories live on a separate dashboard
  page and can be nested inside other categories (self-relation in
  the database, tree built in one query). Every row in the tree,
  top level or nested, has Add subcategory, Edit and Delete. The
  parent list in the form comes from the categories already
  created, nested ones included, and the form shows where the new
  category will sit before you save. Deleting asks first and says
  how many nested categories and events are inside; a category
  whose subtree has events cannot be deleted. Editing can rename a category or move
  it under another parent, and the API refuses a move that would put
  a category inside itself or inside its own nested category.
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

Follow these steps in order. The backend and the frontend run in
**two separate terminals**, and both terminals must stay open while
you use the portal.

**Prerequisites**

- Node.js 18 or newer (with npm)
- Docker, for PostgreSQL — or any local PostgreSQL instance
- Git (only if you are cloning the repository)

### Step 1 — Start the database

Run this from the project root, the folder that contains
`docker-compose.yml`:

```bash
docker compose up -d
```

**What it does:** downloads and starts a PostgreSQL database in
Docker, in the background. The database listens on
`localhost:5432`, with user `eventportal`, password `eventportal`
and database name `eventportal`. These are exactly the values in
`backend/.env.example`, so nothing needs changing.

> **No Docker?** Create a database in your local PostgreSQL, then
> put its connection string in `backend/.env` as `DATABASE_URL`
> (step 2) instead of the default one.

### Step 2 — Run the backend server

Open a terminal in the project root and run these commands **one by
one, in this order**. Do not skip any of them.

> **Already ran an older copy of this code on this machine?**
> Read "If the database already exists from an earlier run" below
> before you run the seed. With an old database and new code, run
> `npx prisma db push` first, then `npm run seed`, then
> `npm run dev`. If you run the seed first it will stop with a
> missing table or missing column error, because the database does
> not have the new tables and columns yet.

```bash
cd backend
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run seed
npm run dev
```

What each command does:

| Command | What it does |
|---------|--------------|
| `cd backend` | Moves into the backend folder. Every command below runs from here. |
| `cp .env.example .env` | Creates your settings file `backend/.env` (database connection, JWT secret, port). **Without this file the server refuses to start** and stops with `Missing DATABASE_URL`. On Windows Command Prompt use `copy .env.example .env` instead. |
| `npm install` | Downloads all the backend libraries (Express, Prisma, Socket.IO and the rest). Takes a minute the first time. |
| `npx prisma generate` | Builds the Prisma client, the code the backend uses to talk to the database. **If you skip this step, both `npm run seed` and `npm run dev` fail** with "@prisma/client did not initialize yet". |
| `npx prisma migrate dev --name init` | Creates the database tables (users, categories, events, event photos). Run this the first time you set the project up, when the database is still empty. |
| `npm run seed` | Fills the database with the demo accounts, categories and events listed below. Login will not work until this has run. |
| `npm run dev` | Starts the backend API server on **http://localhost:4000**. Keep this terminal open — closing it stops the backend. |

**If the database already exists from an earlier run**

This happens when you ran an older copy of the code before and the
database is still sitting on your machine, but the code you have now
is newer, for example after pulling the latest code from GitHub.
The old tables are there, but a table or a column the new code
expects is missing. The seed then stops with an error like this:

```
The table `public.Role` does not exist in the current database.
```

Or login fails with an error like this:

```
The column `User.roleId` does not exist in the current database.
```

Older updates gave the same kind of error for other columns, for
example:

```
The column `User.name` does not exist in the current database.
```

All three errors mean the same thing: the database is older than
the code. The fix is to bring the database in line with the code
before anything else. The order matters here. Run `db push`
first, then the seed, then the server. If you run the seed first,
it will stop on the missing table, and login will keep failing on
the missing column.

The same fix works if migrate complains about schema drift, or any
other table or column is reported missing. Do not run migrate
again. Run these three commands in the `backend` folder, in this
order:

```bash
npx prisma db push
npm run seed
npm run dev
```

What each command does:

| Command | What it does |
|---------|--------------|
| `npx prisma db push` | Updates the database so it matches the current code. Missing columns and tables get added. Your old data stays, nothing is wiped. |
| `npm run seed` | Fills in the demo accounts, categories and events again, so login works with the details in step 4. |
| `npm run dev` | Starts the backend API server on **http://localhost:4000**. |

On a fresh machine you will not see this error, because migrate
creates every table and column in one go. This is only for a
database that was made by an older copy of the code.

One more thing that can go wrong here:
- **`EADDRINUSE: address already in use :::4000`:** an older copy
  of the backend is already running on port 4000. Close that old
  terminal, or find and stop the process: on Windows
  `netstat -ano | findstr :4000` shows the process id, then
  `taskkill /PID <id> /F` stops it (in Git Bash write
  `taskkill //PID <id> //F`). On macOS/Linux use `lsof -i :4000`.
  Then run `npm run dev` again.

### Step 3 — Run the frontend

Open a **second, new terminal** in the project root (leave the
backend terminal running) and run:

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

What each command does:

| Command | What it does |
|---------|--------------|
| `cd frontend` | Moves into the frontend folder. |
| `cp .env.example .env` | Creates `frontend/.env`, which tells the website where the backend is (`VITE_API_URL=http://localhost:4000`). On Windows Command Prompt use `copy .env.example .env`. |
| `npm install` | Downloads all the frontend libraries (React, Vite and the rest). |
| `npm run dev` | Starts the website on **http://localhost:5173**. Keep this terminal open too. |

Now open **http://localhost:5173** in your browser. You should see
the sign-in screen. The frontend talks to the backend on port
4000, so if the page opens but no data loads, the backend terminal
(step 2) is probably not running.

### Step 4 — Login details

The seed creates these accounts. Use them to log in straight away:

| Role  | Username | Password   | What opens after login                    |
|-------|----------|------------|-------------------------------------------|
| Admin | `admin`  | `admin123` | Admin dashboard (sidebar layout)          |
| User  | `rohit`  | `user123`  | Website (Events, Create event, My events) |
| User  | `priya`  | `user123`  | Website                                   |

You can also make your own account: click **Create an account** on
the sign-in screen, enter a full name, a username and a password
(at least 8 characters), and you land on the website signed in. A
new account gets the role picked on the signup form, and that
list never contains Admin, so signup can never make an admin.

Seed data also includes nested categories
(Technology > Conferences > Developer Meetups, Culture > Food
Festivals, Business > Product Launches), five published events and
one scheduled event that stays hidden from the public list until
its publish time — check it in the admin dashboard under
"Not published".

### Common problems and fixes

| Problem | Cause and fix |
|---------|---------------|
| `Missing DATABASE_URL. Copy backend/.env.example to backend/.env` | The settings file does not exist yet. Run `cp .env.example .env` inside the `backend` folder (Windows: `copy .env.example .env`), then start again. |
| `@prisma/client did not initialize yet. Please run "prisma generate"` | The Prisma client was never built. Run `npx prisma generate` in the `backend` folder, then `npm run seed` and `npm run dev`. |
| `EADDRINUSE: address already in use :::4000` | An older backend is still running on port 4000. Close that terminal or stop the process (see step 2), then run `npm run dev` again. |
| Login says the username or password is wrong | The demo accounts are created by the seed. Make sure the database is running, then run `npm run seed` in the `backend` folder and log in with the details in step 4. |
| Website opens on localhost:5173 but no events load | The frontend is running but the backend is not. Check the backend terminal from step 2 — it should be running on http://localhost:4000. Start it again with `cd backend` and `npm run dev` if needed. |
| Migrate complains about schema drift | The database already has tables from an earlier run. Use `npx prisma db push` instead of migrate, then `npm run seed` and `npm run dev`. |
| `The table public.Role does not exist in the current database` (seed stops with this) | You pulled new code but the database is still from an older run, so the new Role table is not there yet. Do not run the seed again yet. In the `backend` folder run `npx prisma db push` first, then `npm run seed`, then `npm run dev`. Old data is not wiped. See "If the database already exists from an earlier run" in step 2. |
| `The column User.roleId does not exist in the current database` (login fails with this) | Same cause: new code, old database. The User table does not have the new roleId column yet. In the `backend` folder run `npx prisma db push` first, then `npm run seed`, then `npm run dev`. |
| `The column User.name does not exist in the current database` (or any other table or column reported missing) | Your database was made by an older copy of the code, so a table or column the new code needs is not there yet. In the `backend` folder run `npx prisma db push` to bring the database in line with the code, then `npm run seed`, then `npm run dev`, in that order. Old data is not wiped. See "If the database already exists from an earlier run" in step 2. |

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
| GET | `/api/auth/signup-roles` | – | Roles open on the signup form. Admin is never in this list |
| POST | `/api/auth/register` | – | Signup (rate limited). Body: `name`, `username`, `password`, optional `email`, `timezone`. Optional `roleId` picks a signup role; a role that is not open for signup, Admin included, is refused with 400. 409 if the username is taken. Returns JWT + sessionId, logged in |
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
| POST | `/api/events/:id/publish` | owner/admin | Publish now: publish time becomes now, event shows in the public list straight away |
| POST | `/api/events/:id/unpublish` | owner/admin | Hide a published event again by moving its publish time to tomorrow |
| GET | `/api/events/admin?filter=all\|published\|unpublished&timezone=` | admin | All events with user + media info |
| GET | `/api/admin/stats` | admin | Dashboard counts + recent events |
| GET | `/api/admin/users` | admin | All users with event counts |
| POST | `/api/admin/users` | admin | Add a user (`name`, `username`, `password`, `roleId` from the role list). Duplicate username is 409 |
| PUT | `/api/admin/users/:id` | admin | Edit a user: name, username and/or role. A role change ends that user's current login. An admin cannot change their own role |
| DELETE | `/api/admin/users/:id` | admin | Delete a user. Blocked for your own account, for the last admin, and while the user has events |
| GET | `/api/admin/roles` | admin | All roles with user counts, Admin included |
| GET | `/api/admin/audit` | admin | Audit trail, newest first, paged. Filters: `entityType`, `action`, `actorId`, `from`, `to`, `search` |
| POST | `/api/admin/roles` | admin | Add a role (`name`, `isAdmin`, `showOnSignup`). Admin access plus shown on signup together is refused |
| PUT | `/api/admin/roles/:id` | admin | Edit a role. The Admin role keeps its access and stays off signup |
| DELETE | `/api/admin/roles/:id` | admin | Delete a role. Blocked while users have it, and for the Admin role |
| GET | `/api/categories` | – | Nested category tree with event counts |
| POST | `/api/categories` | admin | Add category (`parentId` for nesting) |
| PUT | `/api/categories/:id` | admin | Edit category: rename and/or change parent (`parentId: null` moves it to top level). Refuses a parent that is the category itself or one of its nested categories |
| DELETE | `/api/categories/:id` | admin | Delete category (blocked while its subtree has events) |

Errors are JSON: `{ "error": "message" }` with a proper HTTP status
(400 validation, 401 auth, 403 forbidden, 404 not found, 409 conflict).

## Tests

With the backend running and seed data loaded:

```bash
cd backend
npm run test:smoke
```

70 checks: signup validation, duplicate username, signup can
never create an admin, new user creates an event and is blocked
from admin APIs, login validation, wrong password, nested category
create, category rename and parent change, category loop guards
(own parent and nested parent refused), normal user blocked from
category edit, admin adds a user, duplicate username on add,
promote and demote role, role change ending the old login, admin
cannot delete or demote self, normal user blocked from user
management, admin deletes a user, signup roles list without
Admin, signup asking for Admin refused by id and by name, admin
creates and edits a role, signup with the picked role, role with
users cannot be deleted, Admin role cannot be deleted, event create with multiple photos, future event hidden from
the public list, timezone conversion, admin published/unpublished
filters, event detail visibility (published public, scheduled
owner/admin only), parent-category filter including subcategories,
sort validation, publish button putting a scheduled event in the
public list, other user blocked from publishing, unpublish
hiding it again, single-session logout (old token rejected), soft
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
    prisma/schema.prisma      User, Role, Category (nested), Event, EventPhoto
    prisma/seed.ts            Demo users, categories, events
    seed-assets/              Seed event photos (SVG)
    src/index.ts              Express + Socket.IO server, error handling
    src/routes/auth.ts        Signup, login, logout, current user
    src/routes/events.ts      Event CRUD, publish filter, timezone list
    src/routes/admin.ts       Dashboard stats, users, roles (admin only)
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
                              Categories, Users, Roles (admin)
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
