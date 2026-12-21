// Vercel "Build Command": node scripts/vercel-setup.mjs && npx next build
// Bazani tayyorlaydi (jadvallar, himoya qoidalari, admin, darslar). Qayta ishga tushirish xavfsiz.
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";

const need = ["DIRECT_URL", "APP_SECRET"].filter((k) => !process.env[k]);
if (need.length) { console.error("Vercel'da shu o'zgaruvchilar yetishmayapti: " + need.join(", ")); process.exit(1); }
if (process.env.BOOTSTRAP_OWNER_PASSWORD && process.env.BOOTSTRAP_OWNER_PASSWORD.length < 14) { console.error("BOOTSTRAP_OWNER_PASSWORD kamida 14 belgi bo'lishi kerak"); process.exit(1); }

process.env.DATABASE_URL ||= process.env.DIRECT_URL; // faqat yig'ish paytida
const run = (args, input) => execFileSync("npx", args, { stdio: [input ? "pipe" : "inherit", "inherit", "inherit"], input, env: process.env });
const sql = (text) => run(["prisma", "db", "execute", "--schema", "prisma/schema.prisma", "--stdin"], text);
// Saytning cheklangan huquqli baza paroli APP_SECRET'dan hosil qilinadi (src/instrumentation-node.ts bilan bir xil).
const pass = createHmac("sha256", process.env.APP_SECRET).update("academy_app-db").digest("hex") + "Aa1";

run(["prisma", "generate"]);
sql(`CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'academy_app') THEN CREATE ROLE academy_app LOGIN PASSWORD '${pass}';
  ELSE ALTER ROLE academy_app LOGIN PASSWORD '${pass}'; END IF;
END $$;`);
run(["prisma", "db", "push", "--skip-generate"]);
for (const f of ["01_grants", "02_rls", "03_audit", "04_invariants"])
  run(["prisma", "db", "execute", "--schema", "prisma/schema.prisma", "--file", `prisma/sql/${f}.sql`]);
run(["tsx", "prisma/seed.ts"]);
run(["tsx", "scripts/import-manual.ts"]);
run(["tsx", "scripts/import-questions.ts", "content/seed/question-bank.manual.json", "content/seed/question-bank.pilot.json"]);
console.log("Baza tayyor.");
