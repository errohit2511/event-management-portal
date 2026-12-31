import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma";
import type { TokenPayload } from "../lib/socket";

export interface AuthRequest extends Request {
  user?: TokenPayload;
}

// Verifies the JWT AND that this token's session is still the user's
// single active session. If the user logged in from another browser,
// activeSessionId has changed and this request is rejected, even if
// the old browser missed the real-time socket event.
export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required" });
  }
  let payload: TokenPayload;
  try {
    payload = jwt.verify(
      header.slice(7),
      process.env.JWT_SECRET as string
    ) as TokenPayload;
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: {
      activeSessionId: true,
      username: true,
      role: { select: { name: true, isAdmin: true } },
    },
  });
  if (!user || user.activeSessionId !== payload.sessionId) {
    return res.status(401).json({
      error:
        "You have logged in from another browser, so you are logged out from here.",
      code: "SESSION_REPLACED",
    });
  }

  // Role comes from the database, not the token, so an admin changing
  // a role takes effect on the very next request.
  req.user = {
    ...payload,
    role: user.role?.name ?? "User",
    isAdmin: user.role?.isAdmin ?? false,
    username: user.username,
  };
  next();
}

// For public endpoints that show more to the owner/admin than to
// everyone else (event detail): a valid token fills req.user, a
// missing or invalid one simply continues as an anonymous viewer
// instead of failing the request.
export async function optionalAuth(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    try {
      const payload = jwt.verify(
        header.slice(7),
        process.env.JWT_SECRET as string
      ) as TokenPayload;
      const user = await prisma.user.findUnique({
        where: { id: payload.userId },
        select: {
      activeSessionId: true,
      username: true,
      role: { select: { name: true, isAdmin: true } },
    },
      });
      if (user && user.activeSessionId === payload.sessionId) {
        req.user = {
    ...payload,
    role: user.role?.name ?? "User",
    isAdmin: user.role?.isAdmin ?? false,
    username: user.username,
  };
      }
    } catch {
      // Anonymous viewer; the route decides what is visible.
    }
  }
  next();
}

export function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
}
