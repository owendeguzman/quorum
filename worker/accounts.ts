import { DurableObject } from "cloudflare:workers";
import { SIGN_UP_REFUSED, checkSignUp, hashPassword, hashToken, randomHex, verifyPassword } from "./password";

export type Role = "employee" | "teamlead" | "facilities";

export interface Session {
  name: string;
  role: Role;
  /** True for the one-click demo sessions, which belong to no account. */
  demo: boolean;
  email: string | null;
}

const SESSION_DAYS = 7;
/** Accounts are deleted after this, so the demo doesn't keep strangers' email addresses for good. */
const ACCOUNT_DAYS = 30;
const MAX_FAILED_LOGINS = 5;
/** How long an email stays locked (for one IP) after too many wrong passwords. Also the window failures count in. */
const LOCKOUT_MS = 15 * 60 * 1000;

/** The demo people you can try the app as, without an account. */
export const DEMO_PEOPLE: Record<Role, { name: string }> = {
  employee: { name: "Maja Holm" },
  teamlead: { name: "Lars Mikkelsen" },
  facilities: { name: "Jonas Berg" },
};

type Result<T> = { ok: true; value: T } | { ok: false; reason: string };

/**
 * Accounts and sessions, in one Durable Object with SQLite.
 *
 * - New accounts are employees; the facilities role is given by an admin (in the demo, through the
 *   one-click "Try as facilities manager").
 * - Session tokens are random and stored only as a hash.
 * - Five wrong passwords from one IP address lock that email out for that address for 15 minutes. The
 *   lock is per email and IP, so someone else can't lock a person out of their own account by typing
 *   wrong passwords on purpose; guessing from many addresses is slowed by the per-IP limit in the Worker.
 * - Neither form reveals who has an account: sign-in gives one answer for a wrong password and an unknown
 *   email, and sign-up gives the same answer for a taken email as for any other refusal.
 */
export class Accounts extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        password TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        demo INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      DROP TABLE IF EXISTS failed_logins;
      CREATE TABLE IF NOT EXISTS login_failures (
        email TEXT NOT NULL,
        ip TEXT NOT NULL,
        count INTEGER NOT NULL,
        first_at INTEGER NOT NULL,
        PRIMARY KEY (email, ip)
      );
    `);
  }

  private async startSession(fields: { userId: string | null; name: string; role: Role; demo: boolean }) {
    // The visitor gets the raw token in a cookie; only its hash is saved, see hashToken
    const token = randomHex(32);
    const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
    this.ctx.storage.sql.exec(
      "INSERT INTO sessions (token_hash, user_id, name, role, demo, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
      await hashToken(token),
      fields.userId,
      fields.name,
      fields.role,
      fields.demo ? 1 : 0,
      expires,
    );
    // Clean up expired sessions whenever a new one starts, so the table does not grow forever
    this.ctx.storage.sql.exec("DELETE FROM sessions WHERE expires_at < ?", Date.now());
    return token;
  }

  /**
   * Deletes accounts older than ACCOUNT_DAYS, with their sessions and any failed-login counts, and
   * failed-login counts whose window has ended (most are for emails with no account, so nothing else would
   * ever remove them). Run on every sign-up and sign-in, so personal data never outlives the promise on the
   * sign-in page.
   */
  private forgetOldAccounts() {
    this.ctx.storage.sql.exec("DELETE FROM login_failures WHERE first_at < ?", Date.now() - LOCKOUT_MS);
    const cutoff = Date.now() - ACCOUNT_DAYS * 24 * 60 * 60 * 1000;
    const oldUsers = this.ctx.storage.sql
      .exec<{ id: string; email: string }>("SELECT id, email FROM users WHERE created_at < ?", cutoff)
      .toArray();
    for (const user of oldUsers) {
      this.ctx.storage.sql.exec("DELETE FROM sessions WHERE user_id = ?", user.id);
      this.ctx.storage.sql.exec("DELETE FROM login_failures WHERE email = ?", user.email);
      this.ctx.storage.sql.exec("DELETE FROM users WHERE id = ?", user.id);
    }
  }

  async signUp(input: unknown): Promise<Result<string>> {
    this.forgetOldAccounts();
    const checked = checkSignUp(input);
    if (!checked.ok) return checked; // a bad name, email or password: the reason says what to fix
    const { name, email, password } = checked.value;
    // Hash before checking the email, so a taken email takes as long to answer as a new one
    const passwordHash = await hashPassword(password);
    const emailTaken = this.ctx.storage.sql.exec("SELECT 1 FROM users WHERE email = ?", email).toArray().length > 0;
    if (emailTaken) return { ok: false, reason: SIGN_UP_REFUSED };
    const userId = randomHex(12);
    this.ctx.storage.sql.exec(
      "INSERT INTO users (id, email, name, password, role, created_at) VALUES (?, ?, ?, ?, 'employee', ?)",
      userId,
      email,
      name,
      passwordHash,
      Date.now(),
    );
    return { ok: true, value: await this.startSession({ userId, name, role: "employee", demo: false }) };
  }

  /** `ip` is the visitor's address, from the Worker. Failed tries are counted per email and address. */
  async signIn(input: unknown, ip: string): Promise<Result<string>> {
    this.forgetOldAccounts();
    const body = (input ?? {}) as Record<string, unknown>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
    const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
    // One message for every failure, so the form doesn't reveal whether an email has an account
    const wrongCredentials: Result<string> = { ok: false, reason: "That email and password don't match." };
    if (!email || !password) return wrongCredentials;

    const failedLogins = this.ctx.storage.sql
      .exec<{ count: number; first_at: number }>(
        "SELECT count, first_at FROM login_failures WHERE email = ? AND ip = ?",
        email,
        ip,
      )
      .toArray()[0];
    // Lockout: after MAX_FAILED_LOGINS wrong tries within LOCKOUT_MS of the first one, refuse until the window ends.
    // This slows down password guessing against one email from one address.
    if (failedLogins && failedLogins.count >= MAX_FAILED_LOGINS && Date.now() - failedLogins.first_at < LOCKOUT_MS)
      return { ok: false, reason: "Too many attempts. Try again in 15 minutes." };

    const user = this.ctx.storage.sql
      .exec<{ id: string; name: string; password: string; role: Role }>(
        "SELECT id, name, password, role FROM users WHERE email = ?",
        email,
      )
      .toArray()[0];
    // If the email has no account, check against a dummy hash anyway. Skipping the slow hash would make
    // unknown emails answer faster, which would let someone find out who has an account by timing.
    const passwordMatches = await verifyPassword(password, user?.password ?? "pbkdf2$100000$00$00");
    if (!user || !passwordMatches) {
      // Start a new count if there is none yet, or the last window has run out
      const startNewWindow = !failedLogins || Date.now() - failedLogins.first_at >= LOCKOUT_MS;
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO login_failures (email, ip, count, first_at) VALUES (?, ?, ?, ?)",
        email,
        ip,
        startNewWindow ? 1 : failedLogins.count + 1,
        startNewWindow ? Date.now() : failedLogins.first_at,
      );
      return wrongCredentials;
    }
    this.ctx.storage.sql.exec("DELETE FROM login_failures WHERE email = ? AND ip = ?", email, ip);
    return {
      ok: true,
      value: await this.startSession({ userId: user.id, name: user.name, role: user.role, demo: false }),
    };
  }

  async demo(role: Role): Promise<string> {
    return this.startSession({ userId: null, name: DEMO_PEOPLE[role].name, role, demo: true });
  }

  async session(token: string): Promise<Session | null> {
    // Look up by the hash of the token, since the raw token is never stored.
    // LEFT JOIN because demo sessions have no user row, so their email is null.
    const row = this.ctx.storage.sql
      .exec<{ name: string; role: Role; demo: number; expires_at: number; email: string | null }>(
        `SELECT sessions.name, sessions.role, sessions.demo, sessions.expires_at, users.email FROM sessions
         LEFT JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?`,
        await hashToken(token),
      )
      .toArray()[0];
    if (!row || row.expires_at < Date.now()) return null;
    return { name: row.name, role: row.role, demo: row.demo === 1, email: row.email };
  }

  async signOut(token: string): Promise<void> {
    this.ctx.storage.sql.exec("DELETE FROM sessions WHERE token_hash = ?", await hashToken(token));
  }
}
