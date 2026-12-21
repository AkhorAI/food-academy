import { createHmac } from "node:crypto";
// Switch the login rate limiter to Redis (shared across instances) when REDIS_URL is configured.
import Redis from "ioredis";
import { RedisRateLimiter } from "./lib/security/rate-limit.ts";
import { setRateLimiter } from "./modules/identity/service.ts";

if (process.env.REDIS_URL) {
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2, enableOfflineQueue: false });
  setRateLimiter(new RedisRateLimiter(redis));
}

// DATABASE_URL berilmagan bo'lsa, DIRECT_URL va APP_SECRET'dan hosil qilinadi (scripts/vercel-setup.mjs bilan bir xil).
if (!process.env.DATABASE_URL && process.env.DIRECT_URL && process.env.APP_SECRET) {
  const url = new URL(process.env.DIRECT_URL);
  url.username = "academy_app";
  url.password = createHmac("sha256", process.env.APP_SECRET).update("academy_app-db").digest("hex") + "Aa1";
  if (url.hostname.endsWith(".neon.tech") && !url.hostname.includes("-pooler")) {
    url.hostname = url.hostname.replace(".", "-pooler.");
    url.searchParams.set("pgbouncer", "true");
  }
  process.env.DATABASE_URL = url.toString();
}
