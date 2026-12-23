// Runs before next build on Vercel (see vercel.json). Safe to run again: every step is idempotent.
//  1. maps Neon/Vercel variable names to the ones this project uses and checks the URL format (fixes Prisma P1013)
//  2. prisma generate
//  3. (production only) creates/updates the restricted role, pushes the schema, applies the security SQL, seeds the Owner
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const env = process.env;
const fail = (msg) => { console.error("\n[setup] ERROR: " + msg + "\n"); process.exit(1); };
const info = (msg) => console.log("[setup] " + msg);

function clean(raw) {
  let v = (raw ?? "").trim();
  if (!v) return { ok: false, url: "", error: "is empty or not set" };
  v = v.replace(/^(psql|export)\s+/i, "").replace(/^[A-Za-z_][A-Za-z0-9_]*=/, "").trim().replace(/;$/, "").trim();
  const quoted1 = v.startsWith("'") && v.endsWith("'");
  const quoted2 = v.startsWith('"') && v.endsWith('"');
  if (quoted1 === true) v = v.slice(1, -1).trim();
  else if (quoted2 === true) v = v.slice(1, -1).trim();
  if (!/^postgres(ql)?:\/\//i.test(v)) return { ok: false, url: v, error: "must start with postgresql:// (or postgres://)" };
  try { if (!new URL(v).hostname) throw new Error("no host"); } catch { return { ok: false, url: v, error: "is not a valid URL (URL-encode special characters in the password)" }; }
  return { ok: true, url: v };
}

// ---- 1. environment -------------------------------------------------------------------------------------------------
const directCandidates = ["DIRECT_URL", "DATABASE_URL_UNPOOLED", "POSTGRES_URL_NON_POOLING", "DATABASE_URL", "POSTGRES_URL"];
let direct = null, directName = "";
const problems = [];
for (const name of directCandidates) {
  if (!env[name]?.trim()) continue;
  const r = clean(env[name]);
  if (r.ok) { direct = r.url; directName = name; break; }
  problems.push(name + " " + r.error);
}
const isProdDeploy = [env.VERCEL_ENV === "production", env.FORCE_DB_SETUP === "1"].includes(true);

if (!direct) {
  const detail = problems.length ? " Found: " + problems.join("; ") + "." : " None of DIRECT_URL, DATABASE_URL_UNPOOLED, DATABASE_URL is set.";
  if (isProdDeploy) fail("No usable database URL." + detail + " Expected: postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require (copy it from Neon > Connection details, without quotes and without psql).");
  info("No database URL for this (" + (env.VERCEL_ENV ?? "local") + ") build." + detail + " Skipping database steps.");
}
if (direct) {
  info("Database URL taken from " + directName + " (host: " + new URL(direct).hostname + ").");
  env.DIRECT_URL = direct;
  env.DATABASE_URL = direct; // CLI commands run as the owner role
}

function run(cmd, args, extra = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", env: { ...env, ...extra }, shell: false });
  if (r.status !== 0) fail(cmd + " " + args.join(" ") + " failed (exit " + r.status + ").");
}
const bin = (n) => join("node_modules", ".bin", n);

// ---- 2. Prisma client -----------------------------------------------------------------------------------------------
run(bin("prisma"), ["generate"], { DATABASE_URL: direct ?? "postgresql://placeholder:placeholder@localhost:5432/placeholder", DIRECT_URL: direct ?? "postgresql://placeholder:placeholder@localhost:5432/placeholder" });

if (!direct) { info("Database steps skipped (no database URL)."); process.exit(0); }
if (!isProdDeploy) { info("Database steps skipped (only run for production deployments or FORCE_DB_SETUP=1)."); process.exit(0); }

// ---- 3. database ----------------------------------------------------------------------------------------------------
const appPw = env.APP_DB_PASSWORD?.trim();
const appPwOk = appPw ? /^[A-Za-z0-9_-]{16,}$/.test(appPw) : false;
if (!appPwOk)
  fail("APP_DB_PASSWORD must be set: at least 16 characters, only letters, digits, _ and - (it becomes the password of the restricted role academy_app).");
const dbName = decodeURIComponent(new URL(direct).pathname.replace(/^\//, ""));
const dir = mkdtempSync(join(tmpdir(), "setup-"));
const roleSql = join(dir, "role.sql");
const q = (x) => x.replace(/"/g, '""');
writeFileSync(roleSql, [
  "DO $$ BEGIN",
  "  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'academy_app') THEN",
  "    CREATE ROLE academy_app LOGIN;",
  "  END IF;",
  "END $$;",
  "ALTER ROLE academy_app WITH LOGIN PASSWORD '" + appPw + "';",
  "DO $$ BEGIN",
  "  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'academy_app' AND (rolsuper OR rolbypassrls)) THEN",
  "    RAISE EXCEPTION 'academy_app must not be superuser or bypass row level security';",
  "  END IF;",
  "END $$;",
  "CREATE EXTENSION IF NOT EXISTS pgcrypto;",
  'GRANT CONNECT ON DATABASE "' + q(dbName) + '" TO academy_app;',
  ""
].join("\n"));
info("Creating/updating the restricted role academy_app ...");
run(bin("prisma"), ["db", "execute", "--file", roleSql, "--schema", "prisma/schema.prisma"]);
info("Pushing the schema (tables) ...");
run(bin("prisma"), ["db", "push", "--skip-generate", "--schema", "prisma/schema.prisma"]);
for (const f of ["01_grants", "02_rls", "03_audit", "04_invariants"]) {
  info("Applying prisma/sql/" + f + ".sql ...");
  run(bin("prisma"), ["db", "execute", "--file", "prisma/sql/" + f + ".sql", "--schema", "prisma/schema.prisma"]);
}
if (env.BOOTSTRAP_OWNER_USERNAME?.trim() && env.BOOTSTRAP_OWNER_PASSWORD) { info("Seeding positions and the Owner account ..."); run(bin("tsx"), ["prisma/seed.ts"]); }
else info("BOOTSTRAP_OWNER_* not set: Owner not (re)created.");

// ---- 4. content: lessons + question bank (idempotent; imported as DRAFT/IN_REVIEW, so learners see nothing until a reviewer approves) ----
for (const [name, args] of [
  ["lessons", ["scripts/import-manual.ts"]],
  ["questions", ["scripts/import-questions.ts", "content/seed/question-bank.manual.json", "content/seed/question-bank.pilot.json"]],
]) {
  info("Importing " + name + " ...");
  const r = spawnSync(bin("tsx"), args, { stdio: "inherit", env });
  if (r.status !== 0) info("WARNING: " + name + " import failed (exit " + r.status + "). The site still works; content can be imported later.");
}

const app = clean(env.APP_DATABASE_URL);
if (!app.ok) info("WARNING: APP_DATABASE_URL " + app.error + ". Set it to postgresql://academy_app:APP_DB_PASSWORD@POOLED_HOST/" + dbName + "?sslmode=require so the app runs with Row-Level Security.");
info("Database ready.");
