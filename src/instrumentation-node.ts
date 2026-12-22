// Switch the login rate limiter to Redis (shared across instances) when REDIS_URL is configured.
import Redis from "ioredis";
import { RedisRateLimiter } from "./lib/security/rate-limit.ts";
import { setRateLimiter } from "./modules/identity/service.ts";

if (process.env.REDIS_URL) {
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2, enableOfflineQueue: false });
  setRateLimiter(new RedisRateLimiter(redis));
}
