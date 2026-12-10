import crypto from "crypto";

export function generateMagicToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function buildMagicLinkUrl(magicToken: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${base.replace(/\/$/, "")}/book/${magicToken}`;
}
