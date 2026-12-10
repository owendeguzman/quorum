import { parseAction } from "../shared/actions";
import type { Role, Session } from "./accounts";
import { readJsonBody } from "./body";

export { Sandbox } from "./sandbox";
export { Accounts } from "./accounts";

/**
 * The Worker: the API under /api. The React app itself is served as static files before this runs
 * (see run_worker_first in wrangler.jsonc).
 *
 * - /api/auth/*: sign up, sign in (or a one-click demo session), sign out. Everything else needs a session.
 * - Each visitor gets their own sandbox office, named by a random id in a cookie, so two people trying the
 *   demo at once never see each other's bookings.
 * - Facilities numbers and settings are only for the facilities role, checked here on the server.
 */

const SANDBOX_COOKIE = "quorum_sandbox";
const SESSION_COOKIE = "quorum_session";
const HEX_ID = /^[0-9a-f]{32}$/;
const SESSION_TOKEN = /^[0-9a-f]{64}$/;

const SECURITY_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

/** Reads one cookie value from the request, or null if it isn't there. */
function cookie(request: Request, name: string): string | null {
  const match = (request.headers.get("Cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? match[1] : null;
}

// HttpOnly keeps the cookie away from page scripts. SameSite=Lax stops most cross-site requests sending it
const cookieHeader = (name: string, value: string, maxAgeSeconds: number) =>
  `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Lax`;

/**
 * Only accept changes from this site's own pages, so another site can't act for a signed-in visitor
 * (cross-site request forgery). Browsers always send Origin on cross-site POSTs and WebSocket upgrades;
 * a missing Origin means a same-origin GET or a non-browser client, which has no cookie to abuse.
 */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return origin === null || origin === new URL(request.url).origin;
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const headers = new Headers(SECURITY_HEADERS);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

    // All accounts live in one Durable Object, so there is a single source of truth for users and sessions
    const accounts = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts"));
    const token = cookie(request, SESSION_COOKIE);
    const ipAddress = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const tooMany = () => json({ ok: false, reason: "Too many requests. Wait a minute and try again." }, 429);
    // Check the token's shape first, so junk cookies never reach the accounts object. Well-formed ones still
    // do, and every account check goes to that one object, so reads with a session cookie get a generous
    // per-IP limit too (POSTs are limited below).
    const wellFormedToken = token !== null && SESSION_TOKEN.test(token);
    if (wellFormedToken && request.method !== "POST" && !(await env.READ_LIMITER.limit({ key: ipAddress })).success)
      return tooMany();
    const session: Session | null = wellFormedToken ? await accounts.session(token) : null;
    const startSession = (newToken: string) =>
      headers.append("Set-Cookie", cookieHeader(SESSION_COOKIE, newToken, 7 * 24 * 60 * 60));

    try {
      if (request.method === "POST" && !sameOrigin(request)) return json({ error: "Forbidden" }, 403);

      // Rate limits per IP address, so a script can't flood sign-ups, guess passwords (each guess runs a
      // deliberately slow hash) or fill a sandbox. Sign-in and sign-up get a tighter limit than bookings.
      if (request.method === "POST") {
        const limiter = pathname.startsWith("/api/auth/") ? env.AUTH_LIMITER : env.WRITE_LIMITER;
        const { success } = await limiter.limit({ key: ipAddress });
        if (!success) return tooMany();
      }
      let body: unknown = null;
      if (request.method === "POST") {
        const read = await readJsonBody(request);
        if (!read.ok) return json({ ok: false, reason: read.reason }, read.status);
        body = read.body;
      }

      // ---------- accounts ----------
      if (pathname === "/api/auth/me" && request.method === "GET") return json({ session });

      if (pathname === "/api/auth/signup" && request.method === "POST") {
        const result = await accounts.signUp(body);
        if (!result.ok) return json(result, 400);
        startSession(result.value);
        return json({ ok: true });
      }
      if (pathname === "/api/auth/signin" && request.method === "POST") {
        const result = await accounts.signIn(body, ipAddress);
        if (!result.ok) return json(result, 401);
        startSession(result.value);
        return json({ ok: true });
      }
      if (pathname === "/api/auth/demo" && request.method === "POST") {
        const role = (body as { role?: unknown } | null)?.role;
        if (role !== "employee" && role !== "teamlead" && role !== "facilities")
          return json({ ok: false, reason: "Unknown role." }, 400);
        startSession(await accounts.demo(role as Role));
        return json({ ok: true });
      }
      if (pathname === "/api/auth/signout" && request.method === "POST") {
        if (token && SESSION_TOKEN.test(token)) await accounts.signOut(token);
        headers.append("Set-Cookie", cookieHeader(SESSION_COOKIE, "", 0));
        return json({ ok: true });
      }

      // ---------- everything below needs a session ----------
      if (!session) return json({ ok: false, reason: "Sign in first." }, 401);

      // One sandbox per visitor cookie, not per account: demo sessions have no account, and this keeps
      // two people trying the demo at the same time from seeing each other's bookings.
      let sandboxId = cookie(request, SANDBOX_COOKIE);
      if (!sandboxId || !HEX_ID.test(sandboxId)) {
        // Each new id makes a new Durable Object, so limit how often one IP can start a sandbox
        if (!(await env.SANDBOX_LIMITER.limit({ key: ipAddress })).success) return tooMany();
        sandboxId = crypto.randomUUID().replace(/-/g, "");
        headers.append("Set-Cookie", cookieHeader(SANDBOX_COOKIE, sandboxId, 24 * 60 * 60));
      }
      const sandbox = env.SANDBOX.get(env.SANDBOX.idFromName(sandboxId));

      if (pathname === "/api/live" && request.method === "GET") {
        // The sandbox cookie is set by /api/state, which every screen loads before connecting.
        // WebSocket upgrades are GETs, so they skip the POST origin check above and need their own.
        if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
        return sandbox.fetch(request);
      }
      if (pathname === "/api/state" && request.method === "GET") return json(await sandbox.state());

      if (request.method === "POST" && pathname === "/api/act") {
        const action = parseAction(body);
        if (!action) return json({ ok: false, reason: "That isn't a valid action." }, 400);
        const result = await sandbox.act(action, session.name);
        return json(result, result.ok ? 200 : 409);
      }
      if (request.method === "POST" && pathname === "/api/clock") {
        const speed = (body as { speed?: unknown } | null)?.speed;
        if (typeof speed !== "number") return json({ ok: false, reason: "speed must be a number" }, 400);
        const result = await sandbox.setSpeed(speed);
        return json(result, result.ok ? 200 : 400);
      }
      if (request.method === "POST" && pathname === "/api/reset") {
        await sandbox.reset();
        return json({ ok: true });
      }

      // ---------- meeting health: everyone sees their own numbers, only team leads see team totals ----------
      if (pathname === "/api/health" && request.method === "GET") {
        const wantsTeam = new URL(request.url).searchParams.get("view") === "team";
        if (wantsTeam && session.role !== "teamlead")
          return json({ ok: false, reason: "Only team leads can see team totals." }, 403);
        return json(await sandbox.health(session.name, wantsTeam));
      }

      // ---------- facilities only ----------
      // Office-wide stats and the hourly cost setting are management data, so the role is checked here on
      // the server. Hiding the screen in the app alone would not stop a direct API call.
      if (pathname.startsWith("/api/facilities")) {
        if (session.role !== "facilities")
          return json({ ok: false, reason: "Only facilities managers can see this." }, 403);
        if (pathname === "/api/facilities/stats" && request.method === "GET") {
          const period = new URL(request.url).searchParams.get("period") === "today" ? "today" : "week";
          return json(await sandbox.stats(period));
        }
        if (pathname === "/api/facilities/settings" && request.method === "POST") {
          const hourlyCostKr = (body as { hourlyCost?: unknown } | null)?.hourlyCost;
          if (typeof hourlyCostKr !== "number") return json({ ok: false, reason: "hourlyCost must be a number" }, 400);
          const result = await sandbox.setHourlyCost(hourlyCostKr);
          return json(result, result.ok ? 200 : 400);
        }
      }

      return json({ error: "Not found" }, 404);
    } catch (error) {
      console.error(error);
      return json({ error: "Something went wrong" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
