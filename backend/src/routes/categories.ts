import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAdmin, requireAuth } from "../middleware/auth";
import type { AuthRequest } from "../middleware/auth";
import { asyncHandler } from "../middleware/async";

const router = Router();

function slugify(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

interface CategoryNode {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  eventCount: number;
  children: CategoryNode[];
}

// GET /api/categories  -> nested tree (category inside category)
router.get("/", asyncHandler(async (_req, res) => {
  const all = await prisma.category.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { events: true } } },
  });
  const byId = new Map<string, CategoryNode>(
    all.map((c) => [
      c.id,
      { id: c.id, name: c.name, slug: c.slug, parentId: c.parentId, eventCount: c._count.events, children: [] },
    ])
  );
  const roots: CategoryNode[] = [];
  for (const node of byId.values()) {
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  res.json({ categories: roots });
}));

const createSchema = z.object({
  name: z.string().trim().min(2, "Category name is too short").max(80),
  parentId: z.string().nullable().optional(),
});

// POST /api/categories  (admin) - parentId set = nested category
router.post("/", requireAuth, requireAdmin, asyncHandler(async (req: AuthRequest, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }
  const { name, parentId } = parsed.data;

  if (parentId) {
    const parent = await prisma.category.findUnique({ where: { id: parentId } });
    if (!parent) return res.status(400).json({ error: "Parent category not found" });
  }

  const baseSlug = slugify(name);
  let slug = baseSlug;
  let counter = 2;
  while (await prisma.category.findUnique({ where: { slug } })) {
    slug = `${baseSlug}-${counter++}`;
  }

  const category = await prisma.category.create({
    data: { name, slug, parentId: parentId ?? null, createdById: req.user!.userId },
  });
  res.status(201).json({ category });
}));

// DELETE /api/categories/:id (admin) - children are removed by cascade
router.delete("/:id", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const category = await prisma.category.findUnique({ where: { id: req.params.id } });
  if (!category) return res.status(404).json({ error: "Category not found" });
  // Deleting a parent cascades to nested categories, so events in
  // the whole subtree must block the delete, not just this category.
  const all = await prisma.category.findMany({ select: { id: true, parentId: true } });
  const subtree = new Set<string>([category.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of all) {
      if (c.parentId && subtree.has(c.parentId) && !subtree.has(c.id)) {
        subtree.add(c.id);
        grew = true;
      }
    }
  }
  const eventCount = await prisma.event.count({
    where: { categoryId: { in: [...subtree] } },
  });
  if (eventCount > 0) {
    return res.status(409).json({
      error: `Category has ${eventCount} event(s). Move or delete those events first.`,
    });
  }
  await prisma.category.delete({ where: { id: category.id } });
  res.json({ message: "Category deleted" });
}));

export default router;
