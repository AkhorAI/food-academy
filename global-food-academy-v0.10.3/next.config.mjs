/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  reactStrictMode: true,
  // Native / Node-only packages must not be bundled (argon2 is a native addon, ioredis needs node:stream).
  serverExternalPackages: ["@node-rs/argon2", "ioredis", "@prisma/client"],
  typescript: { ignoreBuildErrors: false },
};
