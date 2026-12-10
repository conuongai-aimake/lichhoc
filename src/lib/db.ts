import { PrismaClient } from "@prisma/client";
import { PrismaD1 } from "@prisma/adapter-d1";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { loadEnv } from "@/config/env";

const globalForPrisma = globalThis as unknown as {
  localPrisma: PrismaClient | undefined;
};

/**
 * Lấy PrismaClient tương thích cả Cloudflare Workers (D1 native binding `env.DB`)
 * lẫn môi trường Local Node.js (SQLite `file:./dev.db`).
 */
export function getDb(): PrismaClient {
  let d1Binding: unknown;
  try {
    const ctx = getCloudflareContext();
    d1Binding = (ctx?.env as { DB?: unknown } | undefined)?.DB;
  } catch (err) {
    // Ngoài Cloudflare Workers runtime (pnpm dev / vitest / seed), getCloudflareContext() ném lỗi có chủ đích
    if (loadEnv().NODE_ENV === "production") {
      console.warn(
        `[DB_CF_CONTEXT_UNAVAILABLE] Fallback SQLite local: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (d1Binding) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const adapter = new PrismaD1(d1Binding as any);
    return new PrismaClient({ adapter });
  }

  if (!globalForPrisma.localPrisma) {
    const env = loadEnv();
    globalForPrisma.localPrisma = new PrismaClient({
      log: env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });
  }
  return globalForPrisma.localPrisma;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getDb();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
