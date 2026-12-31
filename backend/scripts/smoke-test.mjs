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
    timezone: "Asia/Kolkata",
  },
});
check(
  "signup creates a normal user, never an admin",
  signup.status === 201 &&
    Boolean(signup.data.token) &&
    signup.data.user.role === "User" && signup.data.user.isAdmin === false &&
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

// 3b. Category edit: rename, move parent, loop guards, admin only
const renamedName = `Smoke Renamed ${Date.now()}`;
const renamed = await api(`/api/categories/${child.data.category.id}`, {
  method: "PUT",
  token: tokenA,
  body: { name: renamedName, parentId: parent.id },
});
check(
  "category rename",
  renamed.status === 200 &&
    renamed.data.category.name === renamedName &&
    renamed.data.category.slug.startsWith("smoke-renamed"),
  JSON.stringify(renamed.data)
);
const movedTop = await api(`/api/categories/${child.data.category.id}`, {
  method: "PUT",
  token: tokenA,
  body: { name: renamedName, parentId: null },
});
check(
  "category moved to top level",
  movedTop.status === 200 && movedTop.data.category.parentId === null
);
const movedBack = await api(`/api/categories/${child.data.category.id}`, {
  method: "PUT",
  token: tokenA,
  body: { name: renamedName, parentId: parent.id },
});
check(
  "category parent changed back",
  movedBack.status === 200 && movedBack.data.category.parentId === parent.id
);
check(
  "category cannot be its own parent",
  (await api(`/api/categories/${child.data.category.id}`, {
    method: "PUT",
    token: tokenA,
    body: { name: renamedName, parentId: child.data.category.id },
  })).status === 400
);
const grandchild = await api("/api/categories", {
  method: "POST",
  token: tokenA,
  body: { name: `Smoke Grandchild ${Date.now()}`, parentId: child.data.category.id },
});
check(
  "category cannot move inside its own nested category",
  grandchild.status === 201 &&
    (await api(`/api/categories/${child.data.category.id}`, {
      method: "PUT",
      token: tokenA,
      body: { name: renamedName, parentId: grandchild.data.category.id },
    })).status === 400
);
check(
  "subcategory created inside a subcategory",
  grandchild.status === 201 &&
    grandchild.data.category.parentId === child.data.category.id
);
const grandchildRenamed = await api(
  `/api/categories/${grandchild.data.category.id}`,
  {
    method: "PUT",
    token: tokenA,
    body: { name: `Smoke Grandchild Renamed ${Date.now()}`, parentId: child.data.category.id },
  }
);
check(
  "subcategory can be edited",
  grandchildRenamed.status === 200 &&
    grandchildRenamed.data.category.name.startsWith("Smoke Grandchild Renamed")
);
check(
  "subcategory can be removed",
  (await api(`/api/categories/${grandchild.data.category.id}`, {
    method: "DELETE",
    token: tokenA,
  })).status === 200
);
check(
  "normal user cannot edit category",
  (await api(`/api/categories/${child.data.category.id}`, {
    method: "PUT",
    token: signupToken,
    body: { name: "Hacked Name", parentId: null },
  })).status === 403
);
check(
  "editing a missing category is 404",
  (await api("/api/categories/does-not-exist", {
    method: "PUT",
    token: tokenA,
    body: { name: "Nope Category", parentId: null },
  })).status === 404
);

// 3c. Admin user management: add, duplicate, edit role, guards, delete
const managedUsername = `managed${Date.now()}`;
const managed = await api("/api/admin/users", {
  method: "POST",
  token: tokenA,
  body: {
    name: "Managed User",
    username: managedUsername,
    password: "password123",
    role: "user",
  },
});
check(
  "admin adds a user",
  managed.status === 201 && managed.data.user.role === "User" && managed.data.user.isAdmin === false,
  JSON.stringify(managed.data)
);
const managedId = managed.data.user.id;
check(
  "duplicate username on admin add is 409",
  (await api("/api/admin/users", {
    method: "POST",
    token: tokenA,
    body: {
      name: "Copy User",
      username: managedUsername.toUpperCase(),
      password: "password123",
      role: "user",
    },
  })).status === 409
);
const promoted = await api(`/api/admin/users/${managedId}`, {
  method: "PUT",
  token: tokenA,
  body: { name: "Managed Admin", role: "admin" },
});
check(
  "admin edits name and promotes role",
  promoted.status === 200 &&
    promoted.data.user.name === "Managed Admin" &&
    promoted.data.user.role === "Admin" && promoted.data.user.isAdmin === true
);
const managedLogin = await api("/api/auth/login", {
  method: "POST",
  body: { username: managedUsername, password: "password123" },
});
check(
  "promoted user signs in as admin",
  managedLogin.status === 200 && managedLogin.data.user.role === "Admin" && managedLogin.data.user.isAdmin === true
);
const demoted = await api(`/api/admin/users/${managedId}`, {
  method: "PUT",
  token: tokenA,
  body: { name: "Managed Admin", role: "user" },
});
check(
  "role change ends the old login token",
  demoted.status === 200 &&
    (await api("/api/auth/me", { token: managedLogin.data.token })).status === 401
);
const adminMe = await api("/api/auth/me", { token: tokenA });
check(
  "admin cannot delete own account",
  (await api(`/api/admin/users/${adminMe.data.user.id}`, {
    method: "DELETE",
    token: tokenA,
  })).status === 400
);
check(
  "last admin cannot demote self",
  (await api(`/api/admin/users/${adminMe.data.user.id}`, {
    method: "PUT",
    token: tokenA,
    body: { name: adminMe.data.user.name, role: "user" },
  })).status === 400
);
check(
  "normal user cannot manage users",
  (await api("/api/admin/users", {
    method: "POST",
    token: signupToken,
    body: {
      name: "Sneaky User",
      username: `sneaky${Date.now()}`,
      password: "password123",
      role: "admin",
    },
  })).status === 403 &&
    (await api(`/api/admin/users/${managedId}`, {
      method: "PUT",
      token: signupToken,
      body: { role: "admin" },
    })).status === 403 &&
    (await api(`/api/admin/users/${managedId}`, {
      method: "DELETE",
      token: signupToken,
    })).status === 403
);
check(
  "admin deletes a user",
  (await api(`/api/admin/users/${managedId}`, {
    method: "DELETE",
    token: tokenA,
  })).status === 200
);
check(
  "deleted user cannot sign in",
  (await api("/api/auth/login", {
    method: "POST",
    body: { username: managedUsername, password: "password123" },
  })).status === 401
);
check(
  "editing a missing user is 404",
  (await api("/api/admin/users/does-not-exist", {
    method: "PUT",
    token: tokenA,
    body: { name: "Nope User", role: "user" },
  })).status === 404
);


// 3d. Role system: signup only shows open roles, Admin never at signup,
// admin controls the role list.
const signupRoles = await api("/api/auth/signup-roles");
check(
  "signup roles list has User and never Admin",
  signupRoles.status === 200 &&
    signupRoles.data.roles.some((r) => r.slug === "user") &&
    !signupRoles.data.roles.some((r) => r.slug === "admin"),
  JSON.stringify(signupRoles.data)
);
const allRoles = await api("/api/admin/roles", { token: tokenA });
const adminRole = allRoles.data.roles.find((r) => r.slug === "admin");
check(
  "admin role list includes Admin for add user",
  allRoles.status === 200 && Boolean(adminRole) && adminRole.isAdmin === true
);
check(
  "signup with Admin role id is refused",
  (await api("/api/auth/register", {
    method: "POST",
    body: {
      name: "Sneaky Admin",
      username: `sneakyadmin${Date.now()}`,
      password: "password123",
      roleId: adminRole.id,
    },
  })).status === 400
);
check(
  "signup asking for admin role by name is refused",
  (await api("/api/auth/register", {
    method: "POST",
    body: {
      name: "Sneaky Admin",
      username: `sneakyadmin2${Date.now()}`,
      password: "password123",
      role: "admin",
    },
  })).status === 400
);
const organizerName = `Organizer ${Date.now()}`;
const organizer = await api("/api/admin/roles", {
  method: "POST",
  token: tokenA,
  body: { name: organizerName, isAdmin: false, showOnSignup: true },
});
check(
  "admin creates a new signup role",
  organizer.status === 201 && organizer.data.role.showOnSignup === true,
  JSON.stringify(organizer.data)
);
const organizerSignup = await api("/api/auth/register", {
  method: "POST",
  body: {
    name: "Organizer User",
    username: `organizer${Date.now()}`,
    password: "password123",
    roleId: organizer.data.role.id,
  },
});
check(
  "signup user gets the picked open role, not admin",
  organizerSignup.status === 201 &&
    organizerSignup.data.user.role === organizerName &&
    organizerSignup.data.user.isAdmin === false,
  JSON.stringify(organizerSignup.data)
);
check(
  "admin-access role cannot show on signup",
  (await api("/api/admin/roles", {
    method: "POST",
    token: tokenA,
    body: { name: `Super ${Date.now()}`, isAdmin: true, showOnSignup: true },
  })).status === 400
);
const editedRole = await api(`/api/admin/roles/${organizer.data.role.id}`, {
  method: "PUT",
  token: tokenA,
  body: { name: organizerName, isAdmin: false, showOnSignup: false },
});
const signupRolesAfter = await api("/api/auth/signup-roles");
check(
  "role edit can hide it from signup",
  editedRole.status === 200 &&
    !signupRolesAfter.data.roles.some((r) => r.id === organizer.data.role.id)
);
check(
  "role with users cannot be deleted",
  (await api(`/api/admin/roles/${organizer.data.role.id}`, {
    method: "DELETE",
    token: tokenA,
  })).status === 409
);
const tempRole = await api("/api/admin/roles", {
  method: "POST",
  token: tokenA,
  body: { name: `Temp ${Date.now()}`, isAdmin: false, showOnSignup: false },
});
check(
  "empty role can be deleted",
  tempRole.status === 201 &&
    (await api(`/api/admin/roles/${tempRole.data.role.id}`, {
      method: "DELETE",
      token: tokenA,
    })).status === 200
);
check(
  "Admin role cannot be deleted",
  (await api(`/api/admin/roles/${adminRole.id}`, {
    method: "DELETE",
    token: tokenA,
  })).status === 400
);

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

const adminDeleted = await api("/api/events/admin?filter=deleted", { token: tokenA });
check(
  "admin deleted filter returns only deleted events",
  adminDeleted.status === 200 &&
    adminDeleted.data.events.every((e) => e.isDeleted)
);
check(
  "admin all filter excludes deleted events",
  (await api("/api/events/admin?filter=all", { token: tokenA })).data.events.every(
    (e) => !e.isDeleted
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


// 6d. Publish button: other user blocked, owner/admin publishes a
// scheduled event straight into the public list, unpublish hides it.
check(
  "other user cannot publish someone else's event",
  (await api(`/api/events/${future.data.event.id}/publish`, {
    method: "POST",
    token: signupToken,
  })).status === 403
);
const publishNow = await api(`/api/events/${future.data.event.id}/publish`, {
  method: "POST",
  token: tokenA,
});
const listAfterPublish = await api("/api/events");
check(
  "publish button puts scheduled event in public list",
  publishNow.status === 200 &&
    listAfterPublish.data.events.some((e) => e.id === future.data.event.id)
);
const unpublish = await api(`/api/events/${future.data.event.id}/unpublish`, {
  method: "POST",
  token: tokenA,
});
const listAfterUnpublish = await api("/api/events");
check(
  "unpublish hides the event again",
  unpublish.status === 200 &&
    !listAfterUnpublish.data.events.some((e) => e.id === future.data.event.id)
);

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


// 12. Audit trail: event create/delete and role change are recorded,
// normal user cannot read it, entity filter works. Audit writes are
// fire and forget, so give them a moment to land.
await new Promise((r) => setTimeout(r, 600));
const auditEvents = await api(
  "/api/admin/audit?entityType=event&search=Smoke%20Published%20Event&limit=50",
  { token: tokenB }
);
check(
  "audit has event create record",
  auditEvents.status === 200 &&
    auditEvents.data.logs.some((l) => l.action === "event.create")
);
check(
  "audit has event delete record",
  auditEvents.data.logs.some((l) => l.action === "event.delete")
);
const auditUsers = await api("/api/admin/audit?entityType=user&limit=50", {
  token: tokenB,
});
check(
  "audit has role change record",
  auditUsers.status === 200 &&
    auditUsers.data.logs.some((l) => l.action === "user.role_change")
);
check(
  "normal user cannot read audit log",
  (await api("/api/admin/audit", { token: signupToken })).status === 403
);
const auditSignup = await api(
  `/api/admin/audit?entityType=user&search=${signupUsername}&limit=50`,
  { token: tokenB }
);
check(
  "signup shows in audit Users section",
  auditSignup.status === 200 &&
    auditSignup.data.logs.some((l) => l.action === "auth.signup"),
  JSON.stringify(auditSignup.data.logs?.map((l) => l.action))
);
const auditAdded = await api(
  `/api/admin/audit?entityType=user&search=${managedUsername}&limit=50`,
  { token: tokenB }
);
check(
  "admin added user shows in audit Users section",
  auditAdded.status === 200 &&
    auditAdded.data.logs.some((l) => l.action === "user.create"),
  JSON.stringify(auditAdded.data.logs?.map((l) => l.action))
);
const auditLogin = await api(
  `/api/admin/audit?entityType=auth&search=${signupUsername}&limit=50`,
  { token: tokenB }
);
check(
  "signup also shows in audit Login section",
  auditLogin.status === 200 &&
    auditLogin.data.logs.some((l) => l.action === "auth.signup")
);
check(
  "audit filter returns only that entity type",
  auditEvents.data.logs.every((l) => l.entityType === "event") &&
    auditEvents.data.total >= auditEvents.data.logs.length
);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
