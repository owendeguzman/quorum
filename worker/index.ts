import { parseAction } from "../shared/actions";

export { Sandbox } from "./sandbox";

/**
 * The Worker: the API under /api. The React app itself is served as static files before this runs
 * (see run_worker_first in wrangler.jsonc).
 *
 * Each visitor gets their own sandbox office, named by a random id in a cookie, so two people trying the
 * demo at once never see each other's bookings.
 */

const COOKIE = "quorum_sandbox";
const SANDBOX_ID = /^[0-9a-f]{32}$/;

const SECURITY_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

const json = (body: unknown, status = 200, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...extra } });

function sandboxId(request: Request): { id: string; isNew: boolean } {
  const cookie = request.headers.get("Cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (match && SANDBOX_ID.test(match[1])) return { id: match[1], isNew: false };
  return { id: crypto.randomUUID().replace(/-/g, ""), isNew: true };
}

const setCookie = (id: string) => ({
  "Set-Cookie": `${COOKIE}=${id}; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=Lax`,
});

/** Only accept changes from this site's own pages, so another site can't act in a visitor's sandbox. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return origin === null || origin === new URL(request.url).origin;
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const { id, isNew } = sandboxId(request);
    const sandbox = env.SANDBOX.get(env.SANDBOX.idFromName(id));
    const cookie = isNew ? setCookie(id) : {};

    try {
      if (request.method === "GET" && pathname === "/api/live") {
        // A new visitor's first request sets the cookie before the socket opens
        if (isNew) return json({ error: "Load /api/state first" }, 409);
        if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
        return sandbox.fetch(request);
      }

      if (request.method === "GET" && pathname === "/api/state") return json(await sandbox.state(), 200, cookie);

      if (request.method === "POST") {
        if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
        const body = await request.json().catch(() => null);

        if (pathname === "/api/act") {
          const action = parseAction(body);
          if (!action) return json({ ok: false, reason: "That isn't a valid action." }, 400, cookie);
          const result = await sandbox.act(action);
          return json(result, result.ok ? 200 : 409, cookie);
        }
        if (pathname === "/api/clock") {
          const speed = (body as { speed?: unknown } | null)?.speed;
          if (typeof speed !== "number") return json({ ok: false, reason: "speed must be a number" }, 400, cookie);
          const result = await sandbox.setSpeed(speed);
          return json(result, result.ok ? 200 : 400, cookie);
        }
        if (pathname === "/api/reset") {
          await sandbox.reset();
          return json({ ok: true }, 200, cookie);
        }
      }

      return json({ error: "Not found" }, 404);
    } catch (error) {
      console.error(error);
      return json({ error: "Something went wrong" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
