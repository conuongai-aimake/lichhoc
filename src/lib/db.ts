import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { loadEnv } from "@/config/env";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  const env = loadEnv();
  const logLevel: Array<"error" | "warn"> =
    env.NODE_ENV === "development" ? ["error", "warn"] : ["error"];

  if (env.DATABASE_URL) {
    const adapter = new PrismaNeon({ connectionString: env.DATABASE_URL });
    return new PrismaClient({
      adapter,
      log: logLevel,
    });
  }

  return new PrismaClient({ log: logLevel });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (loadEnv().NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
