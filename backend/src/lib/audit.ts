import type { Request } from "express";
import { prisma } from "./prisma";
import type { AuthRequest } from "../middleware/auth";

interface AuditInput {
  action: string;
  entityType: "event" | "user" | "category" | "role" | "auth";
  entityId?: string | null;
  entityName?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  // For login and signup the actor is the account itself, and there
  // is no auth token on the request yet.
  actor?: { id: string; name?: string | null; username: string };
}

function toText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

// Writes one audit record. It never blocks or fails the real work:
// if the audit write fails, the error goes to the server log and the
// request carries on as normal.
export function writeAudit(req: Request, input: AuditInput) {
  const authReq = req as AuthRequest;
  const actorId = input.actor?.id ?? authReq.user?.userId ?? null;
  const actorUsername = input.actor?.username ?? authReq.user?.username ?? null;

  void (async () => {
    let actorName = input.actor?.name ?? null;
    if (!actorName && actorId) {
      const actor = await prisma.user.findUnique({
        where: { id: actorId },
        select: { name: true },
      });
      actorName = actor?.name ?? null;
    }
    await prisma.auditLog.create({
      data: {
        actorId,
        actorName,
        actorUsername,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        entityName: input.entityName ?? null,
        oldValue: toText(input.oldValue),
        newValue: toText(input.newValue),
        ipAddress: req.ip ?? null,
        userAgent: req.headers["user-agent"] ?? null,
      },
    });
  })().catch((err) => {
    console.error("Audit log write failed:", err);
  });
}
