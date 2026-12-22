// Prisma config (replaces the deprecated "prisma" key in package.json).
// https://pris.ly/prisma-config
import { defineConfig } from "prisma/config";

// With a config file Prisma no longer loads .env by itself, so load it here (Node 22+).
try { process.loadEnvFile(".env"); } catch { /* no .env file: variables come from the environment */ }

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { seed: "tsx prisma/seed.ts" },
});
