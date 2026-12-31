import { Router } from "express";
import { prisma } from "../lib/prisma";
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
      role: true,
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
      role: u.role,
      timezone: u.timezone,
      createdAt: u.createdAt.toISOString(),
      eventCount: u._count.events,
    })),
  });
}));

export default router;
