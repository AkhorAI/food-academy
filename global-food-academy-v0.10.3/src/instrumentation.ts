// Runs once when the Next.js server starts. The Node-only part lives in a separate file and is imported ONLY
// behind this exact check, so Next does not try to bundle ioredis / pg for the Edge runtime.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node.ts");
  }
}
