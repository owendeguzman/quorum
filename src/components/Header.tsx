import { YOU } from "../../shared/office";
import { dayTime, SPEEDS } from "../../shared/time";
import { link } from "../lib/route";
import type { Office } from "../lib/useOffice";

const SPEED_LABEL: Record<number, string> = { 0: "Pause", 1: "1×", 10: "10×", 60: "60×" };

/** The top bar: where you are, the office clock and its speed, and who you are in the demo. */
export function Header({ office, path }: { office: Office; path: string }) {
  const initials = YOU.name
    .split(" ")
    .map((part) => part[0])
    .join("");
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
        <span className="you">
          <span className="avatar" aria-hidden="true">
            {initials}
          </span>
          {YOU.name} · {YOU.team}
        </span>
      </div>
    </header>
  );
}
