import Redis from "ioredis";
import crypto from "crypto";
import { loadEnv } from "@/config/env";

const CART_LOCK_TTL_SECONDS = 15 * 60; // FR-07: 15 minutes Redis TTL
const MAX_MEMORY_LOCK_ENTRIES = 5000;  // Chặn phình bộ nhớ khi dùng fallback in-memory

interface MemoryEntry {
  value: string;
  expiresAtMs: number;
}

const memoryStore = new Map<string, MemoryEntry>();
let redisClient: Redis | null = null;
let redisFailed = false;

function getRedis(): Redis | null {
  const redisUrl = loadEnv().REDIS_URL;
  if (redisFailed || !redisUrl) return null;
  if (!redisClient) {
    try {
      redisClient = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        lazyConnect: true,
      });
      redisClient.on("error", (err) => {
        redisFailed = true;
        console.warn(`[LOCK_REDIS_FALLBACK] Chuyển sang in-memory lock: ${err.message}`);
      });
    } catch (err) {
      redisFailed = true;
      console.warn(
        `[LOCK_REDIS_INIT_ERROR] Không khởi tạo được Redis, dùng fallback in-memory: ${err instanceof Error ? err.message : String(err)}`
      );
      return null;
    }
  }
  return redisClient;
}

function cleanExpiredMemory() {
  const now = Date.now();
  for (const [k, v] of memoryStore.entries()) {
    if (v.expiresAtMs <= now) memoryStore.delete(k);
  }
  // Giới hạn kích thước cache/lock in-memory theo AGENTS.md Mục 7
  if (memoryStore.size > MAX_MEMORY_LOCK_ENTRIES) {
    const overflow = memoryStore.size - MAX_MEMORY_LOCK_ENTRIES;
    let removed = 0;
    for (const k of memoryStore.keys()) {
      memoryStore.delete(k);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
}

export async function acquireDistributedLock(
  key: string,
  ttlSeconds = 15
): Promise<{ acquired: boolean; token: string }> {
  const token = crypto.randomUUID();
  const lockKey = `hco:lock:${key}`;
  const redis = getRedis();

  if (redis) {
    try {
      const ok = await redis.set(lockKey, token, "EX", ttlSeconds, "NX");
      return { acquired: ok === "OK", token };
    } catch {
      redisFailed = true;
    }
  }

  cleanExpiredMemory();
  if (memoryStore.has(lockKey)) {
    return { acquired: false, token };
  }
  memoryStore.set(lockKey, {
    value: token,
    expiresAtMs: Date.now() + ttlSeconds * 1000,
  });
  return { acquired: true, token };
}

export async function releaseDistributedLock(key: string, token: string): Promise<void> {
  const lockKey = `hco:lock:${key}`;
  const redis = getRedis();

  if (redis) {
    try {
      const current = await redis.get(lockKey);
      if (current === token) {
        await redis.del(lockKey);
      }
      return;
    } catch {
      redisFailed = true;
    }
  }

  const entry = memoryStore.get(lockKey);
  if (entry?.value === token) {
    memoryStore.delete(lockKey);
  }
}

/**
 * FR-07 Cart Locking: Khóa tạm nhân sự & link Zoom trong 15 phút khi học viên đang chọn lịch trọn gói.
 */
export async function lockCartResources(params: {
  enrollmentId: string;
  resourceKeys: string[];
}): Promise<{ ok: boolean; expiresAtIso: string; conflictKey?: string }> {
  const { enrollmentId, resourceKeys } = params;
  const acquiredKeys: string[] = [];
  const expiresAtIso = new Date(Date.now() + CART_LOCK_TTL_SECONDS * 1000).toISOString();
  const redis = getRedis();

  for (const resKey of resourceKeys) {
    const fullKey = `hco:cart:${resKey}`;
    if (redis) {
      try {
        const existing = await redis.get(fullKey);
        if (existing && existing !== enrollmentId) {
          return { ok: false, expiresAtIso, conflictKey: resKey };
        }
        await redis.set(fullKey, enrollmentId, "EX", CART_LOCK_TTL_SECONDS);
        acquiredKeys.push(fullKey);
        continue;
      } catch {
        redisFailed = true;
      }
    }

    cleanExpiredMemory();
    const existing = memoryStore.get(fullKey);
    if (existing && existing.value !== enrollmentId) {
      return { ok: false, expiresAtIso, conflictKey: resKey };
    }
    memoryStore.set(fullKey, {
      value: enrollmentId,
      expiresAtMs: Date.now() + CART_LOCK_TTL_SECONDS * 1000,
    });
    acquiredKeys.push(fullKey);
  }

  return { ok: true, expiresAtIso };
}

export async function releaseCartLocks(enrollmentId: string, resourceKeys: string[]): Promise<void> {
  const redis = getRedis();
  for (const resKey of resourceKeys) {
    const fullKey = `hco:cart:${resKey}`;
    if (redis) {
      try {
        const existing = await redis.get(fullKey);
        if (existing === enrollmentId) await redis.del(fullKey);
        continue;
      } catch {
        redisFailed = true;
      }
    }
    const existing = memoryStore.get(fullKey);
    if (existing?.value === enrollmentId) {
      memoryStore.delete(fullKey);
    }
  }
}
