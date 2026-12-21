import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().optional(),
  APP_ORIGIN: z.string().url(), // e.g. https://academy.example.com (used for CSRF origin check)
  APP_SECRET: z.string().min(48), // HMAC key for CSRF tokens
  TOTP_ENCRYPTION_KEY: z.string().min(40), // base64 of 32 bytes
  S3_ENDPOINT: z.string().url().optional(),
  S3_PUBLIC_ENDPOINT: z.string().url().optional(), // browser-reachable endpoint if different from S3_ENDPOINT
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  ALLOW_MACHINE_TRANSLATIONS: z.enum(["true", "false"]).default("false"),
});
export type Env = z.infer<typeof schema>;
let cached: Env | undefined;
export const getEnv = (): Env => (cached ??= schema.parse(process.env));
export const isProd = () => process.env.NODE_ENV === "production";
