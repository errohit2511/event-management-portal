import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { writeAudit } from "../lib/audit";
import { requireAdmin, requireAuth, type AuthRequest } from "../middleware/auth";
import { asyncHandler } from "../middleware/async";

const router = Router();

// Every route in this file is admin-only: the admin dashboard is a
// separate area from the public website, so its data is too.
router.use(requireAuth, requireAdmin);

// GET /api/admin/stats
// Numbers for the admin dashboard home page. "Published" follows the
// same rule as everywhere else: publishAt <= now and not soft-deleted.
router.get("/stats", asyncHandler(async (_req: AuthRequest, res) => {
  const now = new Date();
  const [
    totalEvents,
    publishedEvents,
    unpublishedEvents,
    deletedEvents,
    totalCategories,
    totalUsers,
    totalPhotos,
  ] = await Promise.all([
    prisma.event.count({ where: { deletedAt: null } }),
    prisma.event.count({ where: { deletedAt: null, publishAt: { lte: now } } }),
    prisma.event.count({ where: { deletedAt: null, publishAt: { gt: now } } }),
    prisma.event.count({ where: { deletedAt: { not: null } } }),
    prisma.category.count(),
    prisma.user.count(),
    prisma.eventPhoto.count(),
  ]);
  const recentEvents = await prisma.event.findMany({
    where: { deletedAt: null },
    select: {
      id: true, title: true, publishAt: true,
      category: { select: { name: true } },
      createdBy: { select: { username: true } },
      _count: { select: { photos: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  res.json({
    recentEvents: recentEvents.map((e) => ({
      id: e.id,
      title: e.title,
      category: e.category.name,
      createdBy: e.createdBy.username,
      photoCount: e._count.photos,
      publishAtUtc: e.publishAt.toISOString(),
      isPublished: e.publishAt <= now,
    })),
    stats: {
      totalEvents,
      publishedEvents,
      unpublishedEvents,
      deletedEvents,
      totalCategories,
      totalUsers,
      totalPhotos,
    },
  });
}));

// GET /api/admin/users
// All registered users with their event counts, for the dashboard
// Users page. Password hashes and session ids are never sent out.
router.get("/users", asyncHandler(async (_req: AuthRequest, res) => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      username: true,
      email: true,
      roleId: true,
      role: { select: { name: true, isAdmin: true } },
      timezone: true,
      createdAt: true,
      _count: { select: { events: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  res.json({
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      username: u.username,
      email: u.email,
      role: u.role?.name ?? "User",
      roleId: u.roleId,
      isAdmin: u.role?.isAdmin ?? false,
      timezone: u.timezone,
      createdAt: u.createdAt.toISOString(),
      eventCount: u._count.events,
    })),
  });
}));


const usernameField = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username must be at least 3 characters")
  .max(30, "Username must be at most 30 characters")
  .regex(
    /^[a-z0-9][a-z0-9_.-]*$/,
    "Username can use letters, numbers, dots, dashes and underscores"
  );

const createUserSchema = z.object({
  name: z.string().trim().min(2, "Please enter the full name").max(80),
  username: usernameField,
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be at most 72 characters"),
  // Admin can give any role here, Admin included. roleId is what the
  // form sends; role (slug) is accepted too.
  roleId: z.string().max(60).optional(),
  role: z.string().trim().toLowerCase().max(60).optional(),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(120).optional(),
});

function publicAdminUser(u: {
  id: string;
  name: string | null;
  username: string;
  email: string;
  roleId: string | null;
  role: { name: string; isAdmin: boolean } | null;
  timezone: string;
  createdAt: Date;
}) {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    email: u.email,
    role: u.role?.name ?? "User",
    roleId: u.roleId,
    isAdmin: u.role?.isAdmin ?? false,
    timezone: u.timezone,
    createdAt: u.createdAt.toISOString(),
  };
}

const adminUserInclude = {
  role: { select: { name: true, isAdmin: true } },
} as const;

async function resolveRole(roleId?: string | null, slug?: string) {
  if (roleId) return prisma.role.findUnique({ where: { id: roleId } });
  if (slug) return prisma.role.findUnique({ where: { slug } });
  return null;
}

// POST /api/admin/users (admin) - create an account with a role.
// Unlike public signup, an admin can create another admin here.
router.post("/users", asyncHandler(async (req: AuthRequest, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }
  const { name, username, password } = parsed.data;
  const role =
    (await resolveRole(parsed.data.roleId, parsed.data.role)) ??
    (await prisma.role.findUnique({ where: { slug: "user" } }));
  if ((parsed.data.roleId || parsed.data.role) && !role) {
    return res.status(400).json({ error: "That role does not exist." });
  }
  const email = parsed.data.email ?? `${username}@eventportal.local`;

  const existing = await prisma.user.findFirst({
    where: { OR: [{ username }, { email }] },
    select: { username: true },
  });
  if (existing) {
    return res.status(409).json({
      error:
        existing.username === username
          ? "This username is already taken. Please choose another one."
          : "An account with this email already exists.",
    });
  }

  try {
    const user = await prisma.user.create({
      data: {
        name,
        username,
        email,
        passwordHash: await bcrypt.hash(password, 10),
        roleId: role?.id ?? null,
        timezone: "Asia/Kolkata",
      },
      include: adminUserInclude,
    });
    writeAudit(req, {
      action: "user.create",
      entityType: "user",
      entityId: user.id,
      entityName: user.username,
      newValue: { name: user.name, role: user.role?.name ?? "User" },
    });
    res.status(201).json({ user: publicAdminUser(user) });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") {
      return res.status(409).json({
        error: "This username is already taken. Please choose another one.",
      });
    }
    throw err;
  }
}));

const updateUserSchema = z.object({
  name: z.string().trim().min(2, "Please enter the full name").max(80).optional(),
  username: usernameField.optional(),
  roleId: z.string().max(60).nullable().optional(),
  role: z.string().trim().toLowerCase().max(60).optional(),
});

// PUT /api/admin/users/:id (admin) - edit name, username and role.
// A role change ends that user's current login, so the old token
// stops working straight away and they sign in again with the new role.
router.put("/users/:id", asyncHandler(async (req: AuthRequest, res) => {
  const target = await prisma.user.findUnique({
    where: { id: req.params.id },
    include: adminUserInclude,
  });
  if (!target) return res.status(404).json({ error: "User not found" });

  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }
  const { name, username } = parsed.data;
  const roleGiven = parsed.data.roleId !== undefined || parsed.data.role !== undefined;
  const role = roleGiven
    ? await resolveRole(parsed.data.roleId, parsed.data.role)
    : target.role
      ? await prisma.role.findUnique({ where: { id: target.roleId ?? "" } })
      : null;
  if (roleGiven && parsed.data.roleId !== null && !role) {
    return res.status(400).json({ error: "That role does not exist." });
  }
  const nextRoleId = roleGiven ? (role?.id ?? null) : target.roleId;

  if (username && username !== target.username) {
    const clash = await prisma.user.findUnique({ where: { username } });
    if (clash) {
      return res.status(409).json({
        error: "This username is already taken. Please choose another one.",
      });
    }
  }

  const roleChanged = roleGiven && nextRoleId !== target.roleId;
  if (roleChanged && target.id === req.user!.userId) {
    return res.status(400).json({
      error: "You cannot change your own role. Ask another admin to do it.",
    });
  }
  if (roleChanged && target.role?.isAdmin && !role?.isAdmin) {
    const adminCount = await prisma.user.count({
      where: { role: { isAdmin: true } },
    });
    if (adminCount <= 1) {
      return res.status(409).json({
        error: "This is the last admin. Make someone else an admin first.",
      });
    }
  }

  const updated = await prisma.user.update({
    where: { id: target.id },
    data: {
      ...(name !== undefined ? { name } : {}),
      ...(username !== undefined
        ? {
            username,
            // Keep the placeholder email in step with the username.
            ...(target.email === `${target.username}@eventportal.local`
              ? { email: `${username}@eventportal.local` }
              : {}),
          }
        : {}),
      ...(roleGiven ? { roleId: nextRoleId } : {}),
      ...(roleChanged ? { activeSessionId: null } : {}),
    },
    include: adminUserInclude,
  });
  writeAudit(req, {
    action: roleChanged ? "user.role_change" : "user.update",
    entityType: "user",
    entityId: updated.id,
    entityName: updated.username,
    oldValue: { name: target.name, role: target.role?.name ?? "User" },
    newValue: { name: updated.name, role: updated.role?.name ?? "User" },
  });
  res.json({ user: publicAdminUser(updated) });
}));

// DELETE /api/admin/users/:id (admin)
// Guards: an admin cannot delete their own account, the last admin
// cannot be removed, and a user who has created events is not
// deleted, so their events never lose their owner.
router.delete("/users/:id", asyncHandler(async (req: AuthRequest, res) => {
  const target = await prisma.user.findUnique({
    where: { id: req.params.id },
    include: {
      role: { select: { name: true, isAdmin: true } },
      _count: { select: { events: true } },
    },
  });
  if (!target) return res.status(404).json({ error: "User not found" });

  if (target.id === req.user!.userId) {
    return res.status(400).json({ error: "You cannot delete your own account." });
  }
  if (target.role?.isAdmin) {
    const adminCount = await prisma.user.count({
      where: { role: { isAdmin: true } },
    });
    if (adminCount <= 1) {
      return res.status(409).json({
        error: "This is the last admin. Make someone else an admin first.",
      });
    }
  }
  if (target._count.events > 0) {
    return res.status(409).json({
      error: `This user has created ${target._count.events} event(s). Delete or move those events first.`,
    });
  }

  await prisma.user.delete({ where: { id: target.id } });
  writeAudit(req, {
    action: "user.delete",
    entityType: "user",
    entityId: target.id,
    entityName: target.username,
    oldValue: { name: target.name, role: target.role?.name ?? "User" },
  });
  res.json({ message: "User deleted" });
}));


// ---- Roles ----
// The admin controls the role list: which roles exist, which ones
// show on the signup form, and which ones get the admin dashboard.
// One rule cannot be changed here: a role with admin access never
// shows on signup, so nobody can sign themselves up as an admin.

function slugifyRole(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function uniqueRoleSlug(name: string, exceptId?: string) {
  const base = slugifyRole(name) || "role";
  let slug = base;
  let counter = 2;
  for (;;) {
    const clash = await prisma.role.findUnique({ where: { slug } });
    if (!clash || clash.id === exceptId) return slug;
    slug = `${base}-${counter++}`;
  }
}

function publicRole(r: {
  id: string;
  name: string;
  slug: string;
  isAdmin: boolean;
  showOnSignup: boolean;
  createdAt: Date;
  _count?: { users: number };
}) {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    isAdmin: r.isAdmin,
    showOnSignup: r.showOnSignup,
    userCount: r._count?.users ?? 0,
    createdAt: r.createdAt.toISOString(),
  };
}

// GET /api/admin/roles - every role, Admin included, with user counts.
router.get("/roles", asyncHandler(async (_req: AuthRequest, res) => {
  const roles = await prisma.role.findMany({
    include: { _count: { select: { users: true } } },
    orderBy: { createdAt: "asc" },
  });
  res.json({ roles: roles.map(publicRole) });
}));

const roleSchema = z.object({
  name: z.string().trim().min(2, "Role name is too short").max(40),
  isAdmin: z.boolean().default(false),
  showOnSignup: z.boolean().default(false),
});

// POST /api/admin/roles
router.post("/roles", asyncHandler(async (req: AuthRequest, res) => {
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }
  const { name, isAdmin, showOnSignup } = parsed.data;
  if (isAdmin && showOnSignup) {
    return res.status(400).json({
      error:
        "A role with admin access cannot show on signup. Turn one of the two off.",
    });
  }
  const role = await prisma.role.create({
    data: { name, slug: await uniqueRoleSlug(name), isAdmin, showOnSignup },
    include: { _count: { select: { users: true } } },
  });
  writeAudit(req, {
    action: "role.create",
    entityType: "role",
    entityId: role.id,
    entityName: role.name,
    newValue: { isAdmin: role.isAdmin, showOnSignup: role.showOnSignup },
  });
  res.status(201).json({ role: publicRole(role) });
}));

const updateRoleSchema = z.object({
  name: z.string().trim().min(2, "Role name is too short").max(40).optional(),
  isAdmin: z.boolean().optional(),
  showOnSignup: z.boolean().optional(),
});

// PUT /api/admin/roles/:id
router.put("/roles/:id", asyncHandler(async (req: AuthRequest, res) => {
  const target = await prisma.role.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json({ error: "Role not found" });

  const parsed = updateRoleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }
  const name = parsed.data.name ?? target.name;
  const isAdmin = parsed.data.isAdmin ?? target.isAdmin;
  const showOnSignup = parsed.data.showOnSignup ?? target.showOnSignup;

  if (isAdmin && showOnSignup) {
    return res.status(400).json({
      error:
        "A role with admin access cannot show on signup. Turn one of the two off.",
    });
  }
  // The built-in Admin role keeps the dashboard and stays off signup,
  // so the admin cannot lock everyone out by editing it.
  if (target.slug === "admin" && !isAdmin) {
    return res.status(400).json({
      error: "The Admin role must keep admin access.",
    });
  }

  const adminAccessChanged = isAdmin !== target.isAdmin;
  const role = await prisma.role.update({
    where: { id: target.id },
    data: {
      name,
      slug: target.slug === "admin" || target.slug === "user"
        ? target.slug
        : await uniqueRoleSlug(name, target.id),
      isAdmin,
      showOnSignup,
    },
    include: { _count: { select: { users: true } } },
  });

  if (adminAccessChanged) {
    // Users in this role sign in again, so their next login carries
    // the new access level.
    await prisma.user.updateMany({
      where: { roleId: target.id },
      data: { activeSessionId: null },
    });
  }
  writeAudit(req, {
    action: "role.update",
    entityType: "role",
    entityId: role.id,
    entityName: role.name,
    oldValue: { name: target.name, isAdmin: target.isAdmin, showOnSignup: target.showOnSignup },
    newValue: { name: role.name, isAdmin: role.isAdmin, showOnSignup: role.showOnSignup },
  });
  res.json({ role: publicRole(role) });
}));

// DELETE /api/admin/roles/:id - only when nobody has the role.
router.delete("/roles/:id", asyncHandler(async (req: AuthRequest, res) => {
  const target = await prisma.role.findUnique({
    where: { id: req.params.id },
    include: { _count: { select: { users: true } } },
  });
  if (!target) return res.status(404).json({ error: "Role not found" });
  if (target.slug === "admin") {
    return res.status(400).json({ error: "The Admin role cannot be deleted." });
  }
  if (target._count.users > 0) {
    return res.status(409).json({
      error: `${target._count.users} user(s) have this role. Move them to another role first.`,
    });
  }
  await prisma.role.delete({ where: { id: target.id } });
  writeAudit(req, {
    action: "role.delete",
    entityType: "role",
    entityId: target.id,
    entityName: target.name,
  });
  res.json({ message: "Role deleted" });
}));


// GET /api/admin/audit - audit trail, admin only.
// Filters: entityType (event/user/category/role/auth), action,
// actorId, from, to (dates), search (actor or entity name).
// Paged: page and limit, newest first.
// A signup is written with entityType "auth" (it belongs with
// logins), but a new account is also a user being created, so the
// Users section includes signups too. Without this, someone who
// signed up never showed under Users, only under Login.
router.get("/audit", asyncHandler(async (req: AuthRequest, res) => {
  const entityType = typeof req.query.entityType === "string" ? req.query.entityType : "";
  const action = typeof req.query.action === "string" ? req.query.action : "";
  const actorId = typeof req.query.actorId === "string" ? req.query.actorId : "";
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : null;
  const to = typeof req.query.to === "string" ? new Date(req.query.to) : null;
  if (from && Number.isNaN(from.getTime())) {
    return res.status(400).json({ error: "From date is not valid" });
  }
  if (to && Number.isNaN(to.getTime())) {
    return res.status(400).json({ error: "To date is not valid" });
  }
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));

  const section =
    entityType === "user"
      ? { OR: [{ entityType: "user" }, { action: "auth.signup" }] }
      : entityType
        ? { entityType }
        : {};
  const where = {
    AND: [
      section,
      ...(action ? [{ action }] : []),
      ...(actorId ? [{ actorId }] : []),
      ...(from || to
        ? [
            {
              createdAt: {
                ...(from ? { gte: from } : {}),
                ...(to ? { lte: to } : {}),
              },
            },
          ]
        : []),
      ...(search
        ? [
            {
              OR: [
                { actorName: { contains: search, mode: "insensitive" as const } },
                { actorUsername: { contains: search, mode: "insensitive" as const } },
                { entityName: { contains: search, mode: "insensitive" as const } },
              ],
            },
          ]
        : []),
    ],
  };

  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  res.json({
    logs: logs.map((log) => ({ ...log, createdAt: log.createdAt.toISOString() })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    limit,
  });
}));

export default router;
