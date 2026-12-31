import { Router } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { writeAudit } from "../lib/audit";
import { formatInTimezone, isValidTimezone } from "../lib/timezone";
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from "../middleware/auth";
import { asyncHandler } from "../middleware/async";

const router = Router();

const uploadDir = path.join(__dirname, "..", "..", "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
      cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}-${safe}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files are allowed for event photos"));
  },
});

const eventInclude = {
  category: { select: { id: true, name: true, slug: true, parentId: true } },
  createdBy: { select: { id: true, username: true, email: true } },
  photos: true,
} as const;

type EventWithRelations = Awaited<
  ReturnType<typeof prisma.event.findFirstOrThrow<{ include: typeof eventInclude }>>
>;

function presentEvent(event: EventWithRelations, timezone: string) {
  const now = new Date();
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    category: event.category,
    createdBy: event.createdBy,
    photos: event.photos.map((p) => ({
      id: p.id,
      url: p.url,
      filename: p.filename,
      mimeType: p.mimeType,
      sizeBytes: p.sizeBytes,
    })),
    // Same instant, three views: UTC for machines, creator zone and
    // viewer zone for humans. This is the timezone requirement.
    publishAtUtc: event.publishAt.toISOString(),
    publishAtCreatorTimezone: formatInTimezone(event.publishAt, event.timezone),
    creatorTimezone: event.timezone,
    publishAtViewerTimezone: formatInTimezone(event.publishAt, timezone),
    viewerTimezone: timezone,
    isPublished: event.publishAt <= now,
    isDeleted: event.deletedAt !== null,
    deletedAt: event.deletedAt?.toISOString() ?? null,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}

// A category filter must include its nested subcategories: picking
// "Technology" should also show events filed under
// Technology > Conferences. Returns the id plus every descendant id.
async function categorySubtreeIds(categoryId: string): Promise<string[]> {
  const all = await prisma.category.findMany({
    select: { id: true, parentId: true },
  });
  const ids = new Set<string>([categoryId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of all) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        grew = true;
      }
    }
  }
  return [...ids];
}

// Breadcrumb for the detail page: root category first, the event's
// own category last, e.g. Technology > Conferences > Developer Meetups.
async function categoryPath(categoryId: string) {
  const all = await prisma.category.findMany({
    select: { id: true, name: true, parentId: true },
  });
  const byId = new Map(all.map((c) => [c.id, c]));
  const path: { id: string; name: string }[] = [];
  let current = byId.get(categoryId);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift({ id: current.id, name: current.name });
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

function viewerTimezone(req: AuthRequest): string {
  const tz = (req.query.timezone as string) || "Asia/Kolkata";
  return isValidTimezone(tz) ? tz : "Asia/Kolkata";
}

// GET /api/events?timezone=America/New_York&search=&categoryId=&sort=
// Public list: only events whose publish time has passed, not deleted.
// categoryId matches the whole nested subtree under that category.
// sort: newest (default) | oldest | title.
router.get("/", asyncHandler(async (req: AuthRequest, res) => {
  const timezone = viewerTimezone(req);
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const categoryId =
    typeof req.query.categoryId === "string" ? req.query.categoryId : "";
  const sort = typeof req.query.sort === "string" ? req.query.sort : "newest";
  if (!["newest", "oldest", "title"].includes(sort)) {
    return res.status(400).json({ error: "Sort must be newest, oldest or title" });
  }
  const categoryIds = categoryId ? await categorySubtreeIds(categoryId) : null;
  const events = await prisma.event.findMany({
    where: {
      deletedAt: null,
      publishAt: { lte: new Date() },
      ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              { description: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    include: eventInclude,
    orderBy:
      sort === "oldest"
        ? { publishAt: "asc" as const }
        : sort === "title"
          ? { title: "asc" as const }
          : { publishAt: "desc" as const },
  });
  res.json({ timezone, events: events.map((e) => presentEvent(e, timezone)) });
}));

// GET /api/events/mine?timezone=...
// The signed-in user's own events in every state (published,
// scheduled, temporarily deleted) so they can manage them.
router.get("/mine", requireAuth, asyncHandler(async (req: AuthRequest, res) => {
  const timezone = viewerTimezone(req);
  const events = await prisma.event.findMany({
    where: { createdById: req.user!.userId },
    include: eventInclude,
    orderBy: { createdAt: "desc" },
  });
  res.json({ timezone, events: events.map((e) => presentEvent(e, timezone)) });
}));

// GET /api/events/admin?filter=published|unpublished|deleted|all&timezone=...
// Admin list: every event with user + media info and publish filter.
router.get(
  "/admin",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthRequest, res) => {
    const timezone = viewerTimezone(req);
    const filter = (req.query.filter as string) || "all";
    if (!["all", "published", "unpublished", "deleted"].includes(filter)) {
      return res.status(400).json({
        error: "Filter must be all, published, unpublished or deleted",
      });
    }
    const now = new Date();
    // These match the dashboard stat cards exactly, so clicking a
    // card opens the same set of events the number counted.
    const where =
      filter === "published"
        ? { deletedAt: null, publishAt: { lte: now } }
        : filter === "unpublished"
          ? { deletedAt: null, publishAt: { gt: now } }
          : filter === "deleted"
            ? { deletedAt: { not: null } }
            : { deletedAt: null };
    const events = await prisma.event.findMany({
      where,
      include: eventInclude,
      orderBy: { publishAt: "desc" },
    });
    res.json({ timezone, filter, events: events.map((e) => presentEvent(e, timezone)) });
  })
);

// GET /api/events/:id?timezone=...
// Event detail for the detail page. A published, non-deleted event
// is visible to everyone, like the public list. A scheduled or
// temporarily deleted event is visible only to its owner and to
// admins, so an unpublished event cannot be guessed by id.
// Also returns the category breadcrumb and related published events
// (same category first, then the latest others) for the detail page.
router.get(
  "/:id",
  optionalAuth,
  asyncHandler(async (req: AuthRequest, res) => {
    const timezone = viewerTimezone(req);
    const event = await prisma.event.findUnique({
      where: { id: req.params.id },
      include: eventInclude,
    });
    if (!event) return res.status(404).json({ error: "Event not found" });

    const isPublic = event.deletedAt === null && event.publishAt <= new Date();
    const isOwner = req.user?.userId === event.createdById;
    const isAdmin = req.user?.isAdmin ?? false;
    if (!isPublic && !isOwner && !isAdmin) {
      // Same answer as a missing event: do not leak that a scheduled
      // or deleted event exists at this id.
      return res.status(404).json({ error: "Event not found" });
    }

    const relatedWhere = {
      deletedAt: null,
      publishAt: { lte: new Date() },
      id: { not: event.id },
    };
    const sameCategory = await prisma.event.findMany({
      where: { ...relatedWhere, categoryId: event.categoryId },
      include: eventInclude,
      orderBy: { publishAt: "desc" },
      take: 3,
    });
    let related = sameCategory;
    if (related.length < 3) {
      const others = await prisma.event.findMany({
        where: {
          ...relatedWhere,
          categoryId: { not: event.categoryId },
        },
        include: eventInclude,
        orderBy: { publishAt: "desc" },
        take: 3 - related.length,
      });
      related = [...related, ...others];
    }

    res.json({
      timezone,
      event: {
        ...presentEvent(event, timezone),
        categoryPath: await categoryPath(event.categoryId),
      },
      relatedEvents: related.map((e) => presentEvent(e, timezone)),
    });
  })
);

const createSchema = z.object({
  title: z.string().trim().min(3, "Title is too short").max(160),
  description: z.string().trim().min(5, "Description is too short").max(5000),
  categoryId: z.string().min(1, "Category is required"),
  // ISO string from the client, e.g. 2027-01-05T10:00:00.000Z (UTC)
  publishAt: z
    .string()
    .min(1, "Publish date and time are required")
    .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid publish date/time"),
  timezone: z
    .string()
    .default("Asia/Kolkata")
    .refine(isValidTimezone, "Invalid timezone"),
});

// POST /api/events  (auth, multipart form, up to 5 photos in "photos")
router.post(
  "/",
  requireAuth,
  upload.array("photos", 5),
  asyncHandler(async (req: AuthRequest, res) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    // If validation fails after multer saved the photos, remove the
    // orphaned files instead of leaving them on disk forever.
    const cleanup = () =>
      files.forEach((file) =>
        fs.promises.unlink(file.path).catch(() => undefined)
      );
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      cleanup();
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    }
    const { title, description, categoryId, publishAt, timezone } = parsed.data;

    const category = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      cleanup();
      return res.status(400).json({ error: "Category not found" });
    }

    const event = await prisma.event.create({
      data: {
        title,
        description,
        categoryId,
        createdById: req.user!.userId,
        publishAt: new Date(publishAt),
        timezone,
        photos: {
          create: files.map((f) => ({
            filename: f.filename,
            url: `/uploads/${f.filename}`,
            mimeType: f.mimetype,
            sizeBytes: f.size,
          })),
        },
      },
      include: eventInclude,
    });
    writeAudit(req, {
      action: "event.create",
      entityType: "event",
      entityId: event.id,
      entityName: event.title,
      newValue: {
        category: event.category.name,
        publishAt: event.publishAt.toISOString(),
        published: event.publishAt <= new Date(),
      },
    });
    res.status(201).json({ event: presentEvent(event, timezone) });
  })
);

const updateSchema = createSchema.extend({
  // Ids of existing photos the user removed in the edit form.
  // Sent as a JSON array string, e.g. '["photoId1","photoId2"]'.
  removePhotoIds: z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (!value) return [] as string[];
      try {
        const parsed: unknown = JSON.parse(value);
        if (
          Array.isArray(parsed) &&
          parsed.every((id) => typeof id === "string")
        ) {
          return parsed;
        }
      } catch {
        // fall through to the validation issue below
      }
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "removePhotoIds must be a JSON array of photo ids",
      });
      return z.NEVER;
    }),
});

// PUT /api/events/:id  (auth, multipart form, same fields as create)
// Owner can edit their own event, admin can edit any event. New
// photos in "photos" are added, ids in "removePhotoIds" are removed,
// the rest stay. Total photos after the edit cannot exceed 5.
// Changing publishAt moves the event between scheduled and published
// automatically, because "published" is just publishAt <= now.
router.put(
  "/:id",
  requireAuth,
  upload.array("photos", 5),
  asyncHandler(async (req: AuthRequest, res) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    // Same orphan cleanup as create: any failure after multer saved
    // the new photos removes them from disk again.
    const cleanup = () =>
      files.forEach((file) =>
        fs.promises.unlink(file.path).catch(() => undefined)
      );

    const event = await prisma.event.findUnique({
      where: { id: req.params.id },
      include: { photos: true },
    });
    if (!event) {
      cleanup();
      return res.status(404).json({ error: "Event not found" });
    }
    const isOwner = event.createdById === req.user!.userId;
    if (!isOwner && !req.user!.isAdmin) {
      cleanup();
      return res.status(403).json({ error: "You can only edit your own events" });
    }

    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      cleanup();
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    }
    const { title, description, categoryId, publishAt, timezone, removePhotoIds } =
      parsed.data;

    const category = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      cleanup();
      return res.status(400).json({ error: "Category not found" });
    }

    const removeIds = [...new Set(removePhotoIds)];
    const removedPhotos = event.photos.filter((p) => removeIds.includes(p.id));
    if (removedPhotos.length !== removeIds.length) {
      cleanup();
      return res
        .status(400)
        .json({ error: "One of the photos to remove does not belong to this event" });
    }
    const totalPhotos = event.photos.length - removedPhotos.length + files.length;
    if (totalPhotos > 5) {
      cleanup();
      return res
        .status(400)
        .json({ error: "An event can have at most 5 photos" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (removedPhotos.length > 0) {
        await tx.eventPhoto.deleteMany({
          where: { id: { in: removedPhotos.map((p) => p.id) } },
        });
      }
      return tx.event.update({
        where: { id: event.id },
        data: {
          title,
          description,
          categoryId,
          publishAt: new Date(publishAt),
          timezone,
          photos: {
            create: files.map((f) => ({
              filename: f.filename,
              url: `/uploads/${f.filename}`,
              mimeType: f.mimetype,
              sizeBytes: f.size,
            })),
          },
        },
        include: eventInclude,
      });
    });

    // Removed upload files go away with their rows. Seed photos live
    // in seed-assets and are shared, so only /uploads files are deleted.
    for (const photo of removedPhotos) {
      if (photo.url.startsWith("/uploads/")) {
        fs.promises
          .unlink(path.join(uploadDir, photo.filename))
          .catch(() => undefined);
      }
    }
    writeAudit(req, {
      action: "event.update",
      entityType: "event",
      entityId: updated.id,
      entityName: updated.title,
      oldValue: { title: event.title, publishAt: event.publishAt.toISOString() },
      newValue: { title: updated.title, publishAt: updated.publishAt.toISOString() },
    });
    res.json({ event: presentEvent(updated, timezone) });
  })
);

// DELETE /api/events/:id?mode=soft|permanent&confirm=true
// Owner or admin. Soft = temporary delete (hidden, recoverable in DB).
// Permanent = row + photo files removed, needs explicit confirm=true,
// which the UI sends only after the confirmation dialog.
router.delete("/:id", requireAuth, asyncHandler(async (req: AuthRequest, res) => {
  const mode = (req.query.mode as string) || "soft";
  if (!["soft", "permanent"].includes(mode)) {
    return res.status(400).json({ error: "Mode must be soft or permanent" });
  }
  const event = await prisma.event.findUnique({
    where: { id: req.params.id },
    include: { photos: true },
  });
  if (!event) return res.status(404).json({ error: "Event not found" });

  const isOwner = event.createdById === req.user!.userId;
  if (!isOwner && !req.user!.isAdmin) {
    return res.status(403).json({ error: "You can only delete your own events" });
  }

  if (mode === "permanent") {
    if (req.query.confirm !== "true") {
      return res.status(400).json({
        error: "Permanent delete needs confirmation. Send ?mode=permanent&confirm=true",
      });
    }
    for (const photo of event.photos) {
      fs.promises.unlink(path.join(uploadDir, photo.filename)).catch(() => undefined);
    }
    await prisma.event.delete({ where: { id: event.id } });
    writeAudit(req, {
      action: "event.delete_permanent",
      entityType: "event",
      entityId: event.id,
      entityName: event.title,
    });
    return res.json({ message: "Event permanently deleted" });
  }

  await prisma.event.update({
    where: { id: event.id },
    data: { deletedAt: new Date() },
  });
  writeAudit(req, {
    action: "event.delete",
    entityType: "event",
    entityId: event.id,
    entityName: event.title,
  });
  res.json({ message: "Event temporarily deleted" });
}));

// POST /api/events/:id/restore (admin) - undo a soft delete
router.post(
  "/:id/restore",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthRequest, res) => {
    const event = await prisma.event.findUnique({ where: { id: req.params.id } });
    if (!event) return res.status(404).json({ error: "Event not found" });
    if (!event.deletedAt) {
      return res.status(400).json({ error: "Event is not deleted" });
    }
    await prisma.event.update({
      where: { id: event.id },
      data: { deletedAt: null },
    });
    writeAudit(req, {
      action: "event.restore",
      entityType: "event",
      entityId: event.id,
      entityName: event.title,
    });
    res.json({ message: "Event restored" });
  })
);


// POST /api/events/:id/publish (owner or admin)
// Publish right now: the publish time becomes now, so the event
// appears in the public list straight away. The rule itself does
// not change, an event is public only when publishAt <= now.
router.post(
  "/:id/publish",
  requireAuth,
  asyncHandler(async (req: AuthRequest, res) => {
    const event = await prisma.event.findUnique({ where: { id: req.params.id } });
    if (!event) return res.status(404).json({ error: "Event not found" });
    const isOwner = event.createdById === req.user!.userId;
    if (!isOwner && !req.user!.isAdmin) {
      return res.status(403).json({ error: "You can only publish your own events" });
    }
    if (event.deletedAt) {
      return res.status(400).json({ error: "A deleted event cannot be published. Restore it first." });
    }
    const updated = await prisma.event.update({
      where: { id: event.id },
      data: { publishAt: new Date() },
    });
    writeAudit(req, {
      action: "event.publish",
      entityType: "event",
      entityId: event.id,
      entityName: event.title,
      oldValue: { publishAt: event.publishAt.toISOString() },
      newValue: { publishAt: updated.publishAt.toISOString() },
    });
    res.json({
      message: "Event published",
      event: { id: updated.id, publishAtUtc: updated.publishAt.toISOString(), isPublished: true },
    });
  })
);

// POST /api/events/:id/unpublish (owner or admin)
// Hide a published event again by moving its publish time to
// tomorrow. It can be published again any time, or edited to a
// different schedule.
router.post(
  "/:id/unpublish",
  requireAuth,
  asyncHandler(async (req: AuthRequest, res) => {
    const event = await prisma.event.findUnique({ where: { id: req.params.id } });
    if (!event) return res.status(404).json({ error: "Event not found" });
    const isOwner = event.createdById === req.user!.userId;
    if (!isOwner && !req.user!.isAdmin) {
      return res.status(403).json({ error: "You can only unpublish your own events" });
    }
    if (event.deletedAt) {
      return res.status(400).json({ error: "A deleted event cannot be unpublished." });
    }
    const updated = await prisma.event.update({
      where: { id: event.id },
      data: { publishAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    writeAudit(req, {
      action: "event.unpublish",
      entityType: "event",
      entityId: event.id,
      entityName: event.title,
      oldValue: { publishAt: event.publishAt.toISOString() },
      newValue: { publishAt: updated.publishAt.toISOString() },
    });
    res.json({
      message: "Event unpublished",
      event: { id: updated.id, publishAtUtc: updated.publishAt.toISOString(), isPublished: false },
    });
  })
);

export default router;
