import { describe, expect, it } from "vitest";
import { SIGN_UP_REFUSED, checkSignUp, hashPassword, hashToken, verifyPassword } from "./password";

describe("passwords", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(stored.startsWith("pbkdf2$100000$")).toBe(true);
    expect(await verifyPassword("correct horse battery", stored)).toBe(true);
    expect(await verifyPassword("correct horse batterY", stored)).toBe(false);
  });

  it("salts every hash, so the same password never gives the same hash", async () => {
    expect(await hashPassword("same password")).not.toBe(await hashPassword("same password"));
  });

  it("rejects a stored value in an unknown format", async () => {
    expect(await verifyPassword("anything", "md5$abc")).toBe(false);
  });

  it("hashes session tokens consistently", async () => {
    expect(await hashToken("abc")).toBe(await hashToken("abc"));
    expect(await hashToken("abc")).not.toBe("abc");
  });
});

describe("sign-up checks", () => {
  it("cleans up good input", () => {
    expect(checkSignUp({ name: " Ana ", email: " Ana@Example.COM ", password: "a long password" })).toEqual({
      ok: true,
      value: { name: "Ana", email: "ana@example.com", password: "a long password" },
    });
  });

  it("says what's wrong", () => {
    expect(checkSignUp({ name: "", email: "a@b.co", password: "long enough!" })).toMatchObject({ ok: false });
    expect(checkSignUp({ name: "A", email: "not-an-email", password: "long enough!" })).toEqual({
      ok: false,
      reason: "Enter a valid email address.",
    });
    expect(checkSignUp({ name: "A", email: "a@b.co", password: "short" })).toMatchObject({ ok: false });
    expect(checkSignUp(null)).toMatchObject({ ok: false });
  });
});

describe("sign-up refusal", () => {
  it("doesn't say whether the email already has an account", () => {
    expect(SIGN_UP_REFUSED).not.toMatch(/already an account|exists|taken/i);
  });
});
