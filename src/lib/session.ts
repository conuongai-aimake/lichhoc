import { getEncryptionKey } from "@/config/env";

export const SESSION_COOKIE_NAME = "hco_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export type SessionRole = "ADMIN" | "OPERATOR" | "STAFF" | "STUDENT";

export interface SessionUser {
  userId: string;
  email: string;
  fullName: string;
  role: SessionRole;
  roles?: SessionRole[];
  exp: number;
}

const VALID_ROLES: SessionRole[] = ["ADMIN", "OPERATOR", "STAFF", "STUDENT"];
const ROLE_PRIORITY: SessionRole[] = ["ADMIN", "OPERATOR", "STAFF", "STUDENT"];

/**
 * Chuẩn hóa danh sách nhiều vai trò của 1 tài khoản (vd: ["ADMIN", "STAFF"]).
 * Luôn đảm bảo bootstrap admin có quyền ADMIN song song với các vai trò khác.
 */
export function normalizeUserRoles(
  primaryRole: SessionRole,
  rawRoles: unknown,
  email?: string
): SessionRole[] {
  const set = new Set<SessionRole>();
  if (VALID_ROLES.includes(primaryRole)) set.add(primaryRole);
  if (Array.isArray(rawRoles)) {
    for (const r of rawRoles) {
      if (typeof r === "string" && VALID_ROLES.includes(r as SessionRole)) {
        set.add(r as SessionRole);
      }
    }
  }
  if (email && isBootstrapAdminEmail(email)) {
    set.add("ADMIN");
  }
  return ROLE_PRIORITY.filter((r) => set.has(r));
}

export function pickPrimaryRole(roles: SessionRole[]): SessionRole {
  for (const r of ROLE_PRIORITY) {
    if (roles.includes(r)) return r;
  }
  return "STUDENT";
}

export function userHasRole(user: Pick<SessionUser, "role" | "roles">, target: SessionRole): boolean {
  if (user.role === target) return true;
  return Array.isArray(user.roles) && user.roles.includes(target);
}

export function userHasAnyRole(
  user: Pick<SessionUser, "role" | "roles">,
  targets: SessionRole[]
): boolean {
  return targets.some((t) => userHasRole(user, t));
}

const BOOTSTRAP_ADMIN_EMAILS = new Set([
  "freedombuildersglobal@gmail.com",
  "conuongai@gmail.com",
  "admin@coaching.vn",
]);

export function isBootstrapAdminEmail(email: string): boolean {
  return BOOTSTRAP_ADMIN_EMAILS.has(email.trim().toLowerCase());
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getHmacKey(): Promise<CryptoKey> {
  const secret = getEncryptionKey();
  return globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

/**
 * Tạo token phiên đăng nhập ký số HMAC-SHA256 (tương thích Edge Middleware + Cloudflare Workers + Node.js).
 */
export async function signSessionToken(
  payload: Omit<SessionUser, "exp">,
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  const fullPayload: SessionUser = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encodedPayload = toBase64Url(new TextEncoder().encode(JSON.stringify(fullPayload)));
  const key = await getHmacKey();
  const sig = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(encodedPayload)
  );
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sig))}`;
}

/**
 * Xác thực token phiên đăng nhập; trả null nếu sai chữ ký hoặc đã hết hạn.
 */
export async function verifySessionToken(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  try {
    const [encodedPayload, encodedSig] = parts;
    const key = await getHmacKey();
    const sigBytes = fromBase64Url(encodedSig);
    const sigBuf = sigBytes.buffer.slice(
      sigBytes.byteOffset,
      sigBytes.byteOffset + sigBytes.byteLength
    ) as ArrayBuffer;
    const valid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      sigBuf,
      new TextEncoder().encode(encodedPayload)
    );
    if (!valid) return null;

    const json = new TextDecoder().decode(fromBase64Url(encodedPayload));
    const parsed = JSON.parse(json) as SessionUser;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch (err) {
    console.warn(
      `[SESSION_VERIFY_FAILED] cause=${err instanceof Error ? err.message : String(err)}`
    );
    return null;
  }
}
