import { useState, type FormEvent } from "react";
import type { Role, SessionApi } from "../lib/session";

/**
 * The way in. Most visitors just want to look around, so the demo buttons come first and need nothing;
 * a real account (email and password) is there for anyone who wants their own name on their bookings.
 */
export function SignInPage({ auth }: { auth: SessionApi }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function demo(role: Role) {
    setBusy(true);
    const result = await auth.tryDemo(role);
    setBusy(false);
    if (!result.ok) setError(result.reason);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    setBusy(true);
    setError(null);
    const result =
      mode === "signin"
        ? await auth.signIn(email, password)
        : await auth.signUp(String(form.get("name") ?? ""), email, password);
    setBusy(false);
    if (!result.ok) setError(result.reason);
  }

  return (
    <main className="signin">
      <div className="signin-intro">
        <span className="brand-name" style={{ fontSize: 28 }}>
          Quorum
        </span>
        <h1>Rooms and time that are booked, but wasted.</h1>
        <p className="muted">
          A live demo office: find and book a room, check in at the door, and see where booked space goes unused.
        </p>
      </div>

      <section className="card signin-card" aria-labelledby="demo-title">
        <h2 id="demo-title" style={{ fontSize: 20 }}>
          Try the demo
        </h2>
        <p className="muted" style={{ margin: 0 }}>
          No sign-up. You get your own copy of the office, so nothing you do affects anyone else.
        </p>
        <div className="demo-choices">
          <button type="button" className="demo-choice" disabled={busy} onClick={() => demo("employee")}>
            <strong>As an employee</strong>
            <span>Maja Holm, Product. Find a room, book it, check in.</span>
          </button>
          <button type="button" className="demo-choice" disabled={busy} onClick={() => demo("teamlead")}>
            <strong>As a team lead</strong>
            <span>Lars Mikkelsen, Product. Plus the team's meeting totals, never anyone's calendar.</span>
          </button>
          <button type="button" className="demo-choice" disabled={busy} onClick={() => demo("facilities")}>
            <strong>As a facilities manager</strong>
            <span>Jonas Berg, Operations. Everything above, plus where room time is wasted.</span>
          </button>
        </div>
      </section>

      <section className="card signin-card" aria-labelledby="account-title">
        <div className="card-head">
          <h2 id="account-title" style={{ fontSize: 18 }}>
            {mode === "signin" ? "Sign in" : "Create an account"}
          </h2>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              setMode(mode === "signin" ? "signup" : "signin");
              setError(null);
            }}
          >
            {mode === "signin" ? "Create an account" : "I have an account"}
          </button>
        </div>
        <form className="form" onSubmit={submit} noValidate>
          {mode === "signup" && (
            <label>
              Name
              <input name="name" autoComplete="name" required maxLength={60} />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required maxLength={254} />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              required
              minLength={mode === "signup" ? 10 : undefined}
              maxLength={200}
              aria-describedby={mode === "signup" ? "password-help" : undefined}
            />
            {mode === "signup" && (
              <span id="password-help" className="muted" style={{ fontSize: 12 }}>
                At least 10 characters.
              </span>
            )}
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {mode === "signin" ? "Sign in" : "Create account"}
          </button>
          {mode === "signup" && (
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              This is a demo. Your email is only used to sign you in, is never verified or contacted, and the account is
              deleted after 30 days. Any address works.
            </p>
          )}
          <a className="small-print" href="/privacy">
            Privacy
          </a>
        </form>
      </section>
    </main>
  );
}
