import { dayTime, SPEEDS } from "../../shared/time";
import { link } from "../lib/route";
import { ROLE_LABEL, type Session } from "../lib/session";
import type { Office } from "../lib/useOffice";

const SPEED_LABEL: Record<number, string> = { 0: "Pause", 1: "1×", 10: "10×", 60: "60×" };

/** The top bar: where you are, the office clock and its speed, and who you are in the demo. */
export function Header({
  office,
  path,
  session,
  onSignOut,
}: {
  office: Office;
  path: string;
  session: Session;
  onSignOut: () => void;
}) {
  const initials = session.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <header className="header">
      <div className="brand">
        <span className="brand-name">Quorum</span>
        <span className="muted" style={{ fontSize: 13 }}>
          Demo office · Floor 3
        </span>
      </div>
      <nav className="nav" aria-label="Main">
        <a {...link("/office")} aria-current={path === "/office" ? "page" : undefined}>
          Office
        </a>
        <a {...link("/panels")} aria-current={path === "/panels" ? "page" : undefined}>
          Door panels
        </a>
        <a {...link("/health")} aria-current={path === "/health" ? "page" : undefined}>
          Meeting health
        </a>
        {session.role === "facilities" && (
          <a {...link("/facilities")} aria-current={path === "/facilities" ? "page" : undefined}>
            Facilities
          </a>
        )}
      </nav>
      <div className="header-end">
        {!office.connected && <span className="offline">Reconnecting…</span>}
        <span className="clock" aria-live="off">
          {dayTime(office.now)}
        </span>
        <div className="segmented" role="group" aria-label="Office clock speed">
          {SPEEDS.map((speed) => (
            <button
              key={speed}
              type="button"
              aria-pressed={office.speed === speed}
              onClick={() => office.setSpeed(speed)}
            >
              {SPEED_LABEL[speed]}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-small" onClick={() => office.reset()}>
          Reset demo
        </button>
        <span className="user-menu">
          <span className="you">
            <span className="avatar" aria-hidden="true">
              {initials}
            </span>
            <span>
              {session.name} · {ROLE_LABEL[session.role]}
              {session.demo && <span className="muted"> (demo)</span>}
            </span>
          </span>
          <button type="button" className="btn btn-small" onClick={onSignOut}>
            Sign out
          </button>
        </span>
      </div>
    </header>
  );
}
