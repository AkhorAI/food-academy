// Idempotent seed. Owner credentials come from ENV at runtime only — nothing is hard-coded.
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { readFileSync } from "node:fs";

// Seed runs as the migration/owner role (DIRECT_URL), never as the runtime role.
const prisma = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const LANGS = ["uz", "ru", "ko", "en", "tr", "kk", "ar"] as const;

async function bootstrapOwner() {
  const username = process.env.BOOTSTRAP_OWNER_USERNAME?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_OWNER_PASSWORD;
  if (!username || !password) { console.log("Owner bootstrap skipped (env not set)."); return; }
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) throw new Error("BOOTSTRAP_OWNER_USERNAME: 3-40 chars, a-z 0-9 . _ - (e.g. shams_surasi)");
  if (password.length < 14) throw new Error("BOOTSTRAP_OWNER_PASSWORD must be at least 14 characters");
  const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 }); // Argon2id
  const user = await prisma.user.upsert({
    where: { username },
    // Normally an existing Owner is left untouched. Setting BOOTSTRAP_OWNER_RESET=1 (server configuration only) re-applies
    // BOOTSTRAP_OWNER_PASSWORD and forces a password change at the next login. Remove the variable afterwards.
    update: process.env.BOOTSTRAP_OWNER_RESET === "1" ? { passwordHash, mustChangePassword: true } : {},
    create: { username, fullName: "Platform Owner", passwordHash, mustChangePassword: true, preferredLang: "en" },
  });
  if (process.env.BOOTSTRAP_OWNER_RESET === "1") console.log("Owner password reset from BOOTSTRAP_OWNER_PASSWORD (remove BOOTSTRAP_OWNER_RESET now).");
  await prisma.roleAssignment.upsert({
    where: { userId_scopeKey: { userId: user.id, scopeKey: "OWNER|GLOBAL|*" } },
    update: {},
    create: { userId: user.id, role: "OWNER", scopeType: "GLOBAL", scopeKey: "OWNER|GLOBAL|*" },
  });
  await prisma.systemControl.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  await prisma.$queryRaw`SELECT audit_append(${user.id}, ${"owner.bootstrap"}, ${"User"}, ${user.id}, ${null}, ${null}, ${"seed"}, ${null}, ${null}::jsonb, ${null}::jsonb)`;
  console.log("Owner ready:", username, "(password change + 2FA enrolment forced at first login)");
}

async function seedPositions() {
  const rows = [
    ["CASHIER", "Cashier", false], ["PACKER", "Product packer", false], ["BEVERAGE", "Beverage", false],
    ["CUSTOMER_HELP", "Customer support", false], ["BURGER_BUILDER", "Burger assembly", true], ["GRILL", "Beef grill", true],
    ["FRYER", "Chicken / cutlet fryer", true], ["SIDES", "Potato / sides", true], ["CONVEYOR", "Conveyor", true],
    ["KITCHEN_LEADER", "Kitchen leader", true], ["SHIFT_MANAGER", "Shift manager", false],
  ] as const;
  for (const [code, nameEn, isKitchen] of rows)
    await prisma.position.upsert({ where: { code }, update: {}, create: { code, nameEn, isKitchen } });
}

async function seedContent() {
  const courses = JSON.parse(readFileSync("content/seed/courses.skeleton.json", "utf8"));
  for (const c of courses.courses) {
    const course = await prisma.course.upsert({
      where: { slug: c.slug }, update: {},
      create: { slug: c.slug, area: c.area, sourceRef: c.sourceRef, sortOrder: c.sortOrder, status: "DRAFT" },
    });
    for (const lang of LANGS)
      await prisma.courseTranslation.upsert({
        where: { courseId_lang: { courseId: course.id, lang } }, update: {},
        create: { courseId: course.id, lang, title: c.title[lang], status: lang === "en" || lang === "uz" ? "REVIEWED" : "MACHINE" },
      });
  }
  const bank = JSON.parse(readFileSync("content/seed/question-bank.pilot.json", "utf8"));
  for (const q of bank.questions) {
    const question = await prisma.question.upsert({
      where: { code: q.code }, update: {},
      create: { code: q.code, area: q.area, difficulty: q.difficulty, sourceRef: q.sourceRef, status: "DRAFT", tags: q.tags },
    });
    for (const lang of LANGS) {
      const t = q.translations[lang];
      await prisma.questionTranslation.upsert({
        where: { questionId_lang: { questionId: question.id, lang } }, update: {},
        create: { questionId: question.id, lang, text: t.text, explanation: t.explanation ?? null, status: "MACHINE" },
      });
    }
    for (const [i, o] of q.options.entries()) {
      const opt = await prisma.questionOption.upsert({
        where: { questionId_key: { questionId: question.id, key: o.key } }, update: {},
        create: { questionId: question.id, key: o.key, isCorrect: o.isCorrect, sortOrder: i },
      });
      for (const lang of LANGS)
        await prisma.optionTranslation.upsert({
          where: { optionId_lang: { optionId: opt.id, lang } }, update: {},
          create: { optionId: opt.id, lang, text: q.translations[lang].options[o.key] },
        });
    }
  }
}

(async () => {
  await bootstrapOwner();
  await seedPositions();
  await seedContent();
})().finally(() => prisma.$disconnect());
