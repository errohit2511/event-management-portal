import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "crypto";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { writeAudit } from "../lib/audit";
import { emitForceLogout } from "../lib/socket";
import { requireAuth, type AuthRequest } from "../middleware/auth";
import { asyncHandler } from "../middleware/async";
import { isValidTimezone } from "../lib/timezone";

const router = Router();

// Add-on asked in the assignment: brute-force protection on login.
// The same protection covers signup, so accounts cannot be created
// in bulk from one address either.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please try again later." },
});

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many signup attempts. Please try again later." },
});

// Usernames are stored lower-case so "Rohit" and "rohit" can never
// become two different accounts.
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

const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, "Username is required").max(60),
  password: z.string().min(1, "Password is required"),
  timezone: z.string().max(60).refine(isValidTimezone, "Invalid timezone").optional(),
});

const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Please enter your full name")
    .max(80, "Name is too long"),
  username: usernameField,
  // bcrypt only reads the first 72 bytes, so longer passwords are
  // rejected instead of being silently truncated.
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be at most 72 characters"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(120).optional(),
  timezone: z.string().max(60).refine(isValidTimezone, "Invalid timezone").optional(),
  // The role picked on the signup form. The server checks below that
  // this role is open for signup. An admin role is never open, so
  // nobody can sign themselves up as an admin, whatever they send.
  roleId: z.string().max(60).optional(),
  role: z.string().trim().toLowerCase().max(60).optional(),
});

interface SessionUser {
  id: string;
  name: string | null;
  username: string;
  email: string;
  roleId: string | null;
  role: { name: string; isAdmin: boolean } | null;
  timezone: string;
  activeSessionId: string | null;
}

const sessionUserInclude = {
  role: { select: { name: true, isAdmin: true } },
} as const;

// Starts the one active session for an account and sends the token.
// Shared by login and signup, so a fresh signup is logged in with
// exactly the same single-session rules as a normal login.
async function startSession(user: SessionUser, timezone?: string) {
  // Single login at a time:
  // 1. Tell any already-connected browser (Safari) in real time that
  //    the account was opened elsewhere (Chrome).
  // 2. Replace activeSessionId so the old token stops working on the
  //    very next API call as well.
  const sessionId = randomUUID();
  if (user.activeSessionId) {
    emitForceLogout(user.id, sessionId);
  }
  await prisma.user.update({
    where: { id: user.id },
    data: {
      activeSessionId: sessionId,
      ...(timezone ? { timezone } : {}),
    },
  });

  const token = jwt.sign(
    { userId: user.id, username: user.username, role: user.role?.name ?? "User", isAdmin: user.role?.isAdmin ?? false, sessionId },
    process.env.JWT_SECRET as string,
    { expiresIn: "7d" }
  );

  return { token, sessionId };
}

function publicUser(user: SessionUser, timezone?: string) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    role: user.role?.name ?? "User",
    roleId: user.roleId,
    isAdmin: user.role?.isAdmin ?? false,
    timezone: timezone ?? user.timezone,
  };
}

// GET /api/auth/signup-roles
// Roles the admin has opened for the signup form. Admin roles are
// never in this list.
router.get("/signup-roles", asyncHandler(async (_req, res) => {
  const roles = await prisma.role.findMany({
    where: { showOnSignup: true, isAdmin: false },
    select: { id: true, name: true, slug: true },
    orderBy: { createdAt: "asc" },
  });
  res.json({ roles });
}));

// POST /api/auth/register
// Creates a normal user account and logs it in straight away.
router.post("/register", registerLimiter, asyncHandler(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }
  const { name, username, password, timezone } = parsed.data;

  // Role for the new account. Only roles the admin has opened for
  // signup can be picked, and an admin role is never open. This is
  // checked here on the server, not trusted from the form.
  let signupRole = null;
  if (parsed.data.roleId || parsed.data.role) {
    signupRole = parsed.data.roleId
      ? await prisma.role.findUnique({ where: { id: parsed.data.roleId } })
      : await prisma.role.findUnique({ where: { slug: parsed.data.role } });
    if (!signupRole || !signupRole.showOnSignup || signupRole.isAdmin) {
      return res.status(400).json({
        error: "That role is not available at signup. Please pick another role.",
      });
    }
  } else {
    signupRole =
      (await prisma.role.findUnique({ where: { slug: "user" } })) ??
      (await prisma.role.findFirst({
        where: { showOnSignup: true, isAdmin: false },
        orderBy: { createdAt: "asc" },
      }));
  }
  // Email is optional at signup. When it is not given, a local
  // placeholder keeps the unique column satisfied, the same way the
  // seeded demo accounts are set up.
  const email = parsed.data.email ?? `${username}@eventportal.local`;

  const existing = await prisma.user.findFirst({
    where: { OR: [{ username }, { email }] },
    select: { username: true, email: true },
  });
  if (existing) {
    return res.status(409).json({
      error:
        existing.username === username
          ? "This username is already taken. Please choose another one."
          : "An account with this email already exists. Please sign in.",
    });
  }

  let user: SessionUser;
  try {
    user = await prisma.user.create({
      data: {
        name,
        username,
        email,
        passwordHash: await bcrypt.hash(password, 10),
        roleId: signupRole?.id ?? null,
        timezone: timezone ?? "Asia/Kolkata",
      },
      include: sessionUserInclude,
    });
  } catch (err) {
    // Two signups for the same username at the same moment: the
    // unique index stops the second one.
    if ((err as { code?: string }).code === "P2002") {
      return res.status(409).json({
        error: "This username is already taken. Please choose another one.",
      });
    }
    throw err;
  }

  const { token, sessionId } = await startSession(user, timezone);
  writeAudit(req, {
    action: "auth.signup",
    entityType: "auth",
    entityId: user.id,
    entityName: user.username,
    newValue: { role: user.role?.name ?? "User" },
    actor: { id: user.id, name: user.name, username: user.username },
  });
  res.status(201).json({ token, sessionId, user: publicUser(user, timezone) });
}));

// POST /api/auth/login
router.post("/login", loginLimiter, asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }
  const { username, password, timezone } = parsed.data;

  const user = await prisma.user.findUnique({ where: { username }, include: sessionUserInclude });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "Invalid username or password" });
  }

  const { token, sessionId } = await startSession(user, timezone);
  writeAudit(req, {
    action: "auth.login",
    entityType: "auth",
    entityId: user.id,
    entityName: user.username,
    actor: { id: user.id, name: user.name, username: user.username },
  });
  res.json({ token, sessionId, user: publicUser(user, timezone) });
}));

// POST /api/auth/logout
router.post("/logout", requireAuth, asyncHandler(async (req: AuthRequest, res) => {
  await prisma.user.update({
    where: { id: req.user!.userId },
    data: { activeSessionId: null },
  });
  res.json({ message: "Logged out" });
}));

// GET /api/auth/me
router.get("/me", requireAuth, asyncHandler(async (req: AuthRequest, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    select: {
      id: true,
      name: true,
      username: true,
      email: true,
      roleId: true,
      role: { select: { name: true, isAdmin: true } },
      timezone: true,
    },
  });
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({
    user: {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      role: user.role?.name ?? "User",
      roleId: user.roleId,
      isAdmin: user.role?.isAdmin ?? false,
      timezone: user.timezone,
    },
  });
}));

export default router;
