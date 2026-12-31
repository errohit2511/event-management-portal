// API smoke test: node scripts/smoke-test.mjs [baseUrl]
// Covers signup, login, single-session logout, category nesting, event create
// with photos, publish scheduling, timezone list, admin filter,
// soft + permanent delete.
const BASE = process.argv[2] ?? "http://localhost:4000";
let passed = 0;
let failed = 0;

function check(name, condition, extra = "") {
  if (condition) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name} ${extra}`);
  }
}

async function api(path, { method = "GET", token, body, form } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// 1. Health + login validation + wrong password
check("health", (await api("/api/health")).status === 200);
check("login validation", (await api("/api/auth/login", { method: "POST", body: {} })).status === 400);
check(
  "wrong password rejected",
  (await api("/api/auth/login", { method: "POST", body: { username: "admin", password: "wrong" } })).status === 401
);

// 1b. Signup: validation, duplicate username, role can never be admin,
// and the new account is logged in straight away.
const signupUsername = `smoke${Date.now()}`;
check(
  "signup short password rejected",
  (await api("/api/auth/register", {
    method: "POST",
    body: { name: "Smoke User", username: signupUsername, password: "short" },
  })).status === 400
);
check(
  "signup invalid username rejected",
  (await api("/api/auth/register", {
    method: "POST",
    body: { name: "Smoke User", username: "no spaces!", password: "password123" },
  })).status === 400
);
const signup = await api("/api/auth/register", {
  method: "POST",
  body: {
    name: "Smoke User",
    username: signupUsername,
    password: "password123",
    role: "ADMIN",
    timezone: "Asia/Kolkata",
  },
});
check(
  "signup creates a normal user, never an admin",
  signup.status === 201 &&
    Boolean(signup.data.token) &&
    signup.data.user.role === "USER" &&
    signup.data.user.name === "Smoke User",
  JSON.stringify(signup.data)
);
const signupToken = signup.data.token;
check(
  "signup duplicate username is 409",
  (await api("/api/auth/register", {
    method: "POST",
    body: { name: "Copy Cat", username: signupUsername.toUpperCase(), password: "password123" },
  })).status === 409
);
const signupMe = await api("/api/auth/me", { token: signupToken });
check(
  "signup session works immediately",
  signupMe.status === 200 && signupMe.data.user.username === signupUsername
);
check(
  "new user cannot open admin APIs",
  (await api("/api/admin/users", { token: signupToken })).status === 403
);

// 2. Admin login (browser A)
const loginA = await api("/api/auth/login", {
  method: "POST",
  body: { username: "admin", password: "admin123", timezone: "Asia/Kolkata" },
});
check("admin login", loginA.status === 200 && Boolean(loginA.data.token));
const tokenA = loginA.data.token;

// 3. Categories: tree + nested create
const cats = await api("/api/categories");
check("category tree", cats.status === 200 && cats.data.categories.length >= 1);
const parent = cats.data.categories[0];
const child = await api("/api/categories", {
  method: "POST",
  token: tokenA,
  body: { name: `Smoke Child ${Date.now()}`, parentId: parent.id },
});
check("nested category create", child.status === 201 && child.data.category.parentId === parent.id);

// 4. Create published event with 2 photos
const png = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000000020001e221bc330000000049454e44ae426082",
  "hex"
);
function eventForm(title, publishAt) {
  const form = new FormData();
  form.append("title", title);
  form.append("description", "Smoke test event description");
  form.append("categoryId", parent.id);
  form.append("publishAt", publishAt);
  form.append("timezone", "Asia/Kolkata");
  form.append("photos", new Blob([png], { type: "image/png" }), "photo1.png");
  form.append("photos", new Blob([png], { type: "image/png" }), "photo2.png");
  return form;
}
const published = await api("/api/events", {
  method: "POST",
  token: tokenA,
  form: eventForm("Smoke Published Event", new Date(Date.now() - 60000).toISOString()),
});
check(
  "event create with multiple photos",
  published.status === 201 && published.data.event.photos.length === 2,
  JSON.stringify(published.data)
);

const signupEvent = await api("/api/events", {
  method: "POST",
  token: signupToken,
  form: eventForm("Smoke Signup User Event", new Date(Date.now() - 60000).toISOString()),
});
check(
  "new signup user can create an event",
  signupEvent.status === 201 &&
    signupEvent.data.event.createdBy.username === signupUsername,
  JSON.stringify(signupEvent.data).slice(0, 200)
);
await api(`/api/events/${signupEvent.data.event.id}?mode=permanent&confirm=true`, {
  method: "DELETE",
  token: signupToken,
});

// 5. Create future event -> must NOT show in public list
const future = await api("/api/events", {
  method: "POST",
  token: tokenA,
  form: eventForm("Smoke Future Event", new Date(Date.now() + 86400000).toISOString()),
});
check("future event create", future.status === 201 && future.data.event.isPublished === false);

const publicList = await api("/api/events?timezone=America/New_York");
const publicTitles = publicList.data.events.map((e) => e.title);
check("published event in public list", publicTitles.includes("Smoke Published Event"));
check("future event hidden from public list", !publicTitles.includes("Smoke Future Event"));
check(
  "timezone conversion present",
  publicList.data.events[0]?.viewerTimezone === "America/New_York" &&
    Boolean(publicList.data.events[0]?.publishAtViewerTimezone)
);

// 6. Admin filters
const adminUnpublished = await api("/api/events/admin?filter=unpublished", { token: tokenA });
check(
  "admin unpublished filter",
  adminUnpublished.data.events.some((e) => e.title === "Smoke Future Event") &&
    adminUnpublished.data.events.every((e) => !e.isPublished)
);
const adminPublished = await api("/api/events/admin?filter=published", { token: tokenA });
check(
  "admin published filter with user+media info",
  adminPublished.data.events.some(
    (e) => e.title === "Smoke Published Event" && e.createdBy.username === "admin" && e.photos.length === 2
  )
);

// 6b. Event detail: published is public, scheduled is owner/admin only
const detail = await api(`/api/events/${published.data.event.id}?timezone=Asia/Kolkata`);
check(
  "published event detail is public with category path + related",
  detail.status === 200 &&
    detail.data.event.id === published.data.event.id &&
    Array.isArray(detail.data.event.categoryPath) &&
    detail.data.event.categoryPath.length >= 1 &&
    Array.isArray(detail.data.relatedEvents),
  JSON.stringify(detail.data).slice(0, 200)
);
const futureDetailAnon = await api(`/api/events/${future.data.event.id}`);
check("scheduled event detail hidden from anonymous", futureDetailAnon.status === 404);
const futureDetailAdmin = await api(`/api/events/${future.data.event.id}`, { token: tokenA });
check(
  "scheduled event detail visible to admin",
  futureDetailAdmin.status === 200 && futureDetailAdmin.data.event.isPublished === false
);
check(
  "missing event detail is 404",
  (await api("/api/events/does-not-exist")).status === 404
);

// 6c. Category filter includes nested subcategories; sort is validated
const childEventForm = eventForm(
  "Smoke Child Category Event",
  new Date(Date.now() - 60000).toISOString()
);
childEventForm.set("categoryId", child.data.category.id);
const childEvent = await api("/api/events", {
  method: "POST",
  token: tokenA,
  form: childEventForm,
});
const parentFilter = await api(`/api/events?categoryId=${parent.id}`);
check(
  "parent category filter includes subcategory events",
  childEvent.status === 201 &&
    parentFilter.data.events.some((e) => e.id === childEvent.data.event.id)
);
check(
  "invalid sort rejected",
  (await api("/api/events?sort=banana")).status === 400
);
await api(`/api/events/${childEvent.data.event.id}?mode=permanent&confirm=true`, {
  method: "DELETE",
  token: tokenA,
});

// 7. Single login at a time: login again (browser B) kills token A
const loginB = await api("/api/auth/login", {
  method: "POST",
  body: { username: "admin", password: "admin123" },
});
check("second login (other browser)", loginB.status === 200);
const oldTokenUse = await api("/api/auth/me", { token: tokenA });
check(
  "old session rejected after new login",
  oldTokenUse.status === 401 && oldTokenUse.data.code === "SESSION_REPLACED",
  JSON.stringify(oldTokenUse.data)
);
const tokenB = loginB.data.token;
check("new session works", (await api("/api/auth/me", { token: tokenB })).status === 200);

// 8. Delete: soft, then permanent needs confirm
const eventId = published.data.event.id;
check(
  "soft delete",
  (await api(`/api/events/${eventId}?mode=soft`, { method: "DELETE", token: tokenB })).status === 200
);
const afterSoft = await api("/api/events");
check(
  "soft-deleted hidden from public list",
  !afterSoft.data.events.some((e) => e.id === eventId)
);
check(
  "permanent delete without confirm blocked",
  (await api(`/api/events/${eventId}?mode=permanent`, { method: "DELETE", token: tokenB })).status === 400
);
check(
  "permanent delete with confirm",
  (await api(`/api/events/${eventId}?mode=permanent&confirm=true`, { method: "DELETE", token: tokenB })).status === 200
);
await api(`/api/events/${future.data.event.id}?mode=permanent&confirm=true`, {
  method: "DELETE",
  token: tokenB,
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
