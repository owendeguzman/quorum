/**
 * Password hashing and sign-up checks, using only the Web Crypto API built into Workers.
 *
 * Passwords are hashed with PBKDF2-SHA-256 and a random salt per user. 100 000 iterations is the most the
 * Workers runtime allows; it makes guessing passwords from a stolen database slow, while a sign-in still
 * takes only a moment.
 */

const ITERATIONS = 100_000;
const encoder = new TextEncoder();

export const toHex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

const fromHex = (hex: string) => new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));

export function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function derive(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    key,
    256,
  );
  return toHex(bits);
}

/** "pbkdf2$<iterations>$<salt>$<hash>", so the cost can be raised later without breaking old hashes. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${toHex(salt)}$${await derive(password, salt)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iterations, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2" || Number(iterations) !== ITERATIONS || !salt || !hash) return false;
  const candidate = await derive(password, fromHex(salt));
  // Compare every character, so the time taken doesn't reveal how much matched
  let difference = candidate.length ^ hash.length;
  for (let i = 0; i < Math.min(candidate.length, hash.length); i++)
    difference |= candidate.charCodeAt(i) ^ hash.charCodeAt(i);
  return difference === 0;
}

/** Session tokens are stored hashed, so a leaked database can't be used to sign in. */
export async function hashToken(token: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}

export interface SignUp {
  name: string;
  email: string;
  password: string;
}

/** Checks a sign-up form. Returns the cleaned values, or a message saying what's wrong. */
export function checkSignUp(input: unknown): { ok: true; value: SignUp } | { ok: false; reason: string } {
  const body = (input ?? {}) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (name.length < 1 || name.length > 60) return { ok: false, reason: "Enter your name (up to 60 characters)." };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { ok: false, reason: "Enter a valid email address." };
  if (password.length < 10) return { ok: false, reason: "Use a password of at least 10 characters." };
  if (password.length > 200) return { ok: false, reason: "That password is too long." };
  return { ok: true, value: { name, email, password } };
}
