import { describe, expect, it } from "vitest";
import { encryptSecret, decryptSecret } from "./crypto";

describe("SRS NFR Security - AES-256-GCM Secret Encryption", () => {
  it("encrypts and decrypts One Zoom host_key and Google refresh tokens cleanly", () => {
    const hostKey = "482910";
    const encrypted = encryptSecret(hostKey);
    expect(encrypted).not.toBe(hostKey);
    expect(encrypted.split(":")).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(hostKey);
  });

  it("produces unique ciphertext per encryption call due to random IV", () => {
    const c1 = encryptSecret("915623");
    const c2 = encryptSecret("915623");
    expect(c1).not.toBe(c2);
    expect(decryptSecret(c1)).toBe("915623");
    expect(decryptSecret(c2)).toBe("915623");
  });
});
