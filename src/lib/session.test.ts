import { describe, expect, it } from "vitest";
import { signSessionToken, verifySessionToken, isBootstrapAdminEmail } from "./session";

describe("Authentication Session (HMAC-SHA256 Edge Token)", () => {
  it("signs and verifies a valid session token cleanly", async () => {
    const token = await signSessionToken({
      userId: "usr_1",
      email: "conuongai@gmail.com",
      fullName: "Nương Ngô",
      role: "ADMIN",
    });

    const verified = await verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.email).toBe("conuongai@gmail.com");
    expect(verified?.role).toBe("ADMIN");
  });

  it("rejects tampered tokens and expired tokens", async () => {
    const token = await signSessionToken(
      { userId: "usr_1", email: "test@coaching.vn", fullName: "Test", role: "STAFF" },
      -10
    );
    expect(await verifySessionToken(token)).toBeNull();
    expect(await verifySessionToken("invalid.token.here")).toBeNull();
    expect(await verifySessionToken(null)).toBeNull();
  });

  it("identifies bootstrap admin email", () => {
    expect(isBootstrapAdminEmail("conuongai@gmail.com")).toBe(true);
    expect(isBootstrapAdminEmail("stranger@gmail.com")).toBe(false);
  });
});
