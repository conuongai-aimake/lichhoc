import { describe, expect, it } from "vitest";
import { getEncryptionKey, loadEnv } from "./env";

describe("AGENTS.md - Centralized Env Config & Security", () => {
  it("rejects missing ENCRYPTION_KEY in production mode", () => {
    expect(() =>
      getEncryptionKey({
        NODE_ENV: "production",
        NEXT_PUBLIC_APP_ENV: "production",
        ENCRYPTION_KEY: "",
      })
    ).toThrow(/SECURITY_MISSING_ENCRYPTION_KEY/);
  });

  it("accepts a valid 64-hex ENCRYPTION_KEY in production mode", () => {
    const prodKey = "9f4c2a8e1b7d3056a2e8c4f1d9b37602e5a1c8f4b2d70936a8e2f5c1d4b97023";
    expect(
      getEncryptionKey({
        NODE_ENV: "production",
        NEXT_PUBLIC_APP_ENV: "production",
        ENCRYPTION_KEY: prodKey,
      })
    ).toBe(prodKey);
  });

  it("falls back safely in development/test when ENCRYPTION_KEY is unset", () => {
    const key = getEncryptionKey({ NODE_ENV: "test", ENCRYPTION_KEY: "" });
    expect(key.length).toBeGreaterThanOrEqual(32);
  });

  it("loads typed defaults cleanly", () => {
    const env = loadEnv({ NODE_ENV: "development" });
    expect(env.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
  });
});
