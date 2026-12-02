import { useCallback, useEffect, useState } from "react";

export type Role = "employee" | "teamlead" | "facilities";

export interface Session {
  name: string;
  role: Role;
  demo: boolean;
  email: string | null;
}

export const ROLE_LABEL: Record<Role, string> = {
  employee: "Employee",
  teamlead: "Team lead",
  facilities: "Facilities manager",
};

type Result = { ok: true } | { ok: false; reason: string };

/** POSTs JSON to an auth endpoint and turns any failure, including a network error, into a reason to show. */
async function send(path: string, body: unknown = {}): Promise<Result> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json()) as Partial<Result> & { reason?: string };
    return response.ok ? { ok: true } : { ok: false, reason: data.reason ?? "Something went wrong." };
  } catch {
    return { ok: false, reason: "Couldn't reach the server. Check your connection." };
  }
}

/** Who's signed in, and the ways to sign in and out. The session itself is an HttpOnly cookie. */
export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/me");
      const data = (await response.json()) as { session: Session | null };
      setSession(data.session);
    } catch {
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // After a successful sign-in, sign-up or demo, ask the server who we are now (the cookie has changed)
  const refreshIfOk = (result: Result) => {
    if (result.ok) void refresh();
    return result;
  };

  return {
    session,
    loading,
    tryDemo: async (role: Role) => refreshIfOk(await send("/api/auth/demo", { role })),
    signIn: async (email: string, password: string) => refreshIfOk(await send("/api/auth/signin", { email, password })),
    signUp: async (name: string, email: string, password: string) =>
      refreshIfOk(await send("/api/auth/signup", { name, email, password })),
    signOut: async () => {
      await send("/api/auth/signout");
      setSession(null);
    },
  };
}

export type SessionApi = ReturnType<typeof useSession>;
