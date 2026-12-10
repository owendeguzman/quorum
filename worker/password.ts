/**
 * Password hashing and sign-up checks, using only the Web Crypto API built into Workers.
 *
 * PBKDF2-SHA-256 with a random salt per user. 100 000 iterations is the most the Workers runtime allows:
 * slow enough to make guessing from a stolen database expensive, fast enough for a normal sign-in.
 */

const ITERATIONS = 100_000;
const encoder = new TextEncoder();

export const toHex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

// Splits the string into two-character pairs, each pair is one byte
const fromHex = (hex: string) => new Uint8Array(hex.match(/../g)!.map((hexPair) => parseInt(hexPair, 16)));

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

/** Stored as "pbkdf2$<iterations>$<salt>$<hash>", so the cost can be raised later without breaking old hashes. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${toHex(salt)}$${await derive(password, salt)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iterations, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2" || Number(iterations) !== ITERATIONS || !salt || !hash) return false;
  const candidate = await derive(password, fromHex(salt));
  // Constant-time comparison: always check every character instead of stopping at the first mismatch,
  // so an attacker can't learn how much of the hash matched from how long the answer took.
  let difference = candidate.length ^ hash.length;
  for (let index = 0; index < Math.min(candidate.length, hash.length); index++)
    difference |= candidate.charCodeAt(index) ^ hash.charCodeAt(index);
  return difference === 0;
}

/**
 * Session tokens are stored only as a hash, so a leaked database can't be used to sign in.
 * Plain SHA-256 is enough here (no salt or PBKDF2) because tokens are 32 random bytes, not guessable.
 */
export async function hashToken(token: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}

/**
 * Sign-up's answer when the account can't be made. The same words for a taken email as for any other
 * refusal, so the form can't be used to check whether someone has an account, and a real user still knows
 * what to do. Form mistakes (a short password, say) get their own message, which reveals nothing.
 */
export const SIGN_UP_REFUSED = "Couldn't create that account. If you already have one, sign in.";

export interface SignUp {
  name: string;
  email: string;
  password: string;
}

/** Checks a sign-up form. Returns the trimmed values, or a message saying what's wrong. */
export function checkSignUp(input: unknown): { ok: true; value: SignUp } | { ok: false; reason: string } {
  const body = (input ?? {}) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (name.length < 1 || name.length > 60) return { ok: false, reason: "Enter your name (up to 60 characters)." };
  // 254 is the longest email address allowed by the spec. The pattern is a loose "something@something.tld"
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { ok: false, reason: "Enter a valid email address." };
  if (password.length < 10) return { ok: false, reason: "Use a password of at least 10 characters." };
  // An upper limit stops someone sending a huge password to make hashing slow
  if (password.length > 200) return { ok: false, reason: "That password is too long." };
  return { ok: true, value: { name, email, password } };
}
