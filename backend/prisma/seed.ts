import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// Demo data so the portal can be evaluated immediately after setup:
// one admin, two users, nested categories, published + scheduled
// events, and seed photos served from backend/seed-assets.
const prisma = new PrismaClient();

async function upsertRole(
  name: string,
  slug: string,
  isAdmin: boolean,
  showOnSignup: boolean
) {
  return prisma.role.upsert({
    where: { slug },
    // Keep the built-in roles safe on every seed run: Admin keeps the
    // dashboard and never shows on signup, User shows on signup.
    update: { name, isAdmin, showOnSignup },
    create: { name, slug, isAdmin, showOnSignup },
  });
}

async function upsertUser(
  name: string,
  username: string,
  email: string,
  password: string,
  roleId: string
) {
  return prisma.user.upsert({
    where: { username },
    update: { name, roleId },
    create: {
      name,
      username,
      email,
      passwordHash: await bcrypt.hash(password, 10),
      roleId,
      timezone: "Asia/Kolkata",
    },
  });
}

async function upsertCategory(
  name: string,
  slug: string,
  createdById: string,
  parentId?: string
) {
  return prisma.category.upsert({
    where: { slug },
    update: {},
    create: { name, slug, parentId: parentId ?? null, createdById },
  });
}

async function main() {
  const adminRole = await upsertRole("Admin", "admin", true, false);
  const userRole = await upsertRole("User", "user", false, true);

  const admin = await upsertUser("Portal Admin", "admin", "admin@eventportal.local", "admin123", adminRole.id);
  const rohit = await upsertUser("Rohit Kumar", "rohit", "rohit@eventportal.local", "user123", userRole.id);
  const priya = await upsertUser("Priya Sharma", "priya", "priya@eventportal.local", "user123", userRole.id);

  // Nested tree: Technology > Conferences > Developer Meetups,
  // Culture > Food Festivals, Business > Product Launches.
  const tech = await upsertCategory("Technology", "technology", admin.id);
  const conferences = await upsertCategory("Conferences", "conferences", admin.id, tech.id);
  const meetups = await upsertCategory("Developer Meetups", "developer-meetups", admin.id, conferences.id);
  const culture = await upsertCategory("Culture", "culture", admin.id);
  const food = await upsertCategory("Food Festivals", "food-festivals", admin.id, culture.id);
  const business = await upsertCategory("Business", "business", admin.id);
  const launches = await upsertCategory("Product Launches", "product-launches", admin.id, business.id);

  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;

  const seedEvents = [
    {
      title: "Node.js Backend Conference 2027",
      description:
        "A full day on Node.js APIs, PostgreSQL, Prisma and real-time systems with Socket.IO.\n\nSessions cover authentication with single-session login, rate limiting, timezone-safe scheduling and production debugging. Every talk is followed by an open discussion, so bring the problems you are stuck on at work.\n\nWho should come: backend and full-stack developers who ship Node.js in production. Lunch and coffee are included in the day pass.",
      categoryId: conferences.id,
      createdById: admin.id,
      publishAt: new Date(now - hour),
      photos: ["node-conference.svg", "meetup.svg", "product-launch.svg"],
    },
    {
      title: "API Design and PostgreSQL Summit",
      description:
        "A half-day summit on designing REST APIs that stay clean as the product grows, and on PostgreSQL indexing, migrations and query tuning with Prisma.\n\nIncludes a live walkthrough of a production schema, from nested categories to soft deletes, and a panel on what breaks first when traffic grows.",
      categoryId: conferences.id,
      createdById: rohit.id,
      publishAt: new Date(now - 3 * hour),
      photos: ["meetup.svg", "node-conference.svg"],
    },
    {
      title: "Winter Food Festival",
      description:
        "Street food, live counters and regional specialities from across India, with evening performances.\n\nMore than forty stalls, from old Delhi chaat to coastal seafood, plus a home-chef corner and a dessert lane. Entry is free; food coupons are available at the gate.",
      categoryId: food.id,
      createdById: rohit.id,
      publishAt: new Date(now - day),
      photos: ["food-festival.svg", "product-launch.svg"],
    },
    {
      title: "Delhi Developer Meetup",
      description:
        "Monthly community meetup: two talks on full-stack architecture, lightning demos and networking.\n\nThis month we look at real-time features with Socket.IO and at keeping a React codebase tidy as the team grows. Doors open thirty minutes early for coffee and introductions.",
      categoryId: meetups.id,
      createdById: priya.id,
      publishAt: new Date(now - 2 * day),
      photos: ["meetup.svg", "node-conference.svg"],
    },
    {
      title: "React and TypeScript Evening",
      description:
        "An evening meetup on React and TypeScript in production: component libraries, form validation, and the mistakes that make large frontends slow.\n\nTwo short talks, then open demos from the community. Bring a laptop if you want to show what you built.",
      categoryId: meetups.id,
      createdById: rohit.id,
      publishAt: new Date(now - 3 * day),
      photos: ["node-conference.svg", "meetup.svg"],
    },
    {
      title: "Upcoming Product Launch (scheduled)",
      description:
        "This event is scheduled for the future, so it must NOT appear in the public list yet. Admin can see it under Not published until the publish time arrives.",
      categoryId: launches.id,
      createdById: admin.id,
      publishAt: new Date(now + 7 * day),
      photos: ["product-launch.svg"],
    },
  ];

  for (const event of seedEvents) {
    const existing = await prisma.event.findFirst({
      where: { title: event.title },
      include: { photos: true },
    });
    if (existing) {
      // Repair seed photos on an older database too. The event may
      // already be there with no photo rows, or with a photo path
      // from an older copy of the code. Running the seed again puts
      // the right /seed-assets path back instead of skipping it.
      for (const filename of event.photos) {
        const url = `/seed-assets/${filename}`;
        const photo = existing.photos.find((ph) => ph.filename === filename);
        if (!photo) {
          await prisma.eventPhoto.create({
            data: {
              eventId: existing.id,
              filename,
              url,
              mimeType: "image/svg+xml",
              sizeBytes: 1024,
            },
          });
        } else if (photo.url !== url) {
          await prisma.eventPhoto.update({
            where: { id: photo.id },
            data: { url },
          });
        }
      }
      continue;
    }
    await prisma.event.create({
      data: {
        title: event.title,
        description: event.description,
        categoryId: event.categoryId,
        createdById: event.createdById,
        publishAt: event.publishAt,
        timezone: "Asia/Kolkata",
        photos: {
          create: event.photos.map((filename) => ({
            filename,
            url: `/seed-assets/${filename}`,
            mimeType: "image/svg+xml",
            sizeBytes: 1024,
          })),
        },
      },
    });
  }

  console.log("Seed complete.");
  console.log("Admin login -> username: admin / password: admin123 (admin dashboard)");
  console.log("User login  -> username: rohit / password: user123 (website)");
  console.log("User login  -> username: priya / password: user123 (website)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
