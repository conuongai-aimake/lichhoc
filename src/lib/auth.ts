import crypto from "crypto";
import { loadEnv } from "@/config/env";

export function generateMagicToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function buildMagicLinkUrl(magicToken: string): string {
  const base = loadEnv().NEXT_PUBLIC_APP_URL;
  return `${base.replace(/\/$/, "")}/book/${magicToken}`;
}
