import { useMemo } from "react";
import type { Action } from "../../shared/actions";
import type { Room } from "../../shared/office";
import { RELEASE_AFTER } from "../../shared/status";
import { countdown, dayTime, hhmm } from "../../shared/time";
import { link } from "../lib/route";
import type { Office } from "../lib/useOffice";
import { organizerName, todayFor, viewRoom } from "../lib/view";
import "./panel.css";

interface Props {
  office: Office;
  room: Room;
  notify: (message: string) => void;
}

const RING = 2 * Math.PI * 96;

/**
 * The tablet by a room's door. Big, calm and readable from a few metres: what the room is doing, the
 * meeting, and only the buttons that make sense right now. When a booking is waiting for check-in, a ring
 * counts down to the moment the room is given back.
 */
export function PanelPage({ office, room, notify }: Props) {
  const { now, bookings } = office;
  const view = useMemo(() => viewRoom(room, bookings, now), [room, bookings, now]);
  const later = todayFor(bookings, room.id, now).filter((b) => b.start > now);

  async function run(action: Action, success: string) {
    const result = await office.act(action);
    notify(result.ok ? success : result.reason);
  }

  const status = view.status;
  const meeting =
    status.kind === "busy" || status.kind === "waiting" ? status.booking : status.kind === "soon" ? status.next : null;

  let badge = "Free";
  let headline = view.freeFor > 0 ? `Free until ${hhmm(now + view.freeFor)}` : "Free";
  if (status.kind === "busy") [badge, headline] = ["In use", `Busy until ${hhmm(status.until)}`];
  if (status.kind === "waiting") [badge, headline] = ["Waiting for check-in", "Is this your meeting?"];
  if (status.kind === "soon") [badge, headline] = ["Starting soon", `Booked from ${hhmm(status.next.start)}`];
  if (status.kind === "free" && !status.next) headline = "Free for the rest of the day";

  const bookable = [15, 30, 60].filter((m) => m <= view.freeFor);

  return (
    <main className={`panel panel-${status.kind}`}>
      <header className="panel-head">
        <div className="panel-room">
          <h1>{room.name}</h1>
          <span>
            {room.capacity} seats · {room.equipment.join(" · ")}
          </span>
        </div>
        <span className="panel-clock">{dayTime(now)}</span>
      </header>

      <section className="panel-status" aria-live="polite">
        {status.kind === "waiting" && (
          <div className="ring" role="timer" aria-label={`Released in ${countdown(status.releasesAt - now)}`}>
            <svg width="220" height="220" viewBox="0 0 220 220" aria-hidden="true">
              <circle cx="110" cy="110" r="96" className="ring-track" />
              <circle
                cx="110"
                cy="110"
                r="96"
                className="ring-value"
                strokeDasharray={RING}
                strokeDashoffset={RING * (1 - Math.max(0, status.releasesAt - now) / RELEASE_AFTER)}
                transform="rotate(-90 110 110)"
              />
            </svg>
            <div className="ring-text">
              <strong>{countdown(status.releasesAt - now)}</strong>
              <span>until released</span>
            </div>
          </div>
        )}
        <div className="panel-words">
          <span className="panel-badge">
            <span aria-hidden="true" />
            {badge}
          </span>
          <h2>{headline}</h2>
          {meeting && (
            <div className="panel-meeting">
              <strong>{meeting.private ? "Private" : meeting.title}</strong>
              <span>
                {[
                  organizerName(meeting),
                  `${hhmm(meeting.start)}–${hhmm(meeting.end)}`,
                  `${meeting.invitedIds.length} invited`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
          )}
          {status.kind === "free" && status.recentlyReleased && (
            <p className="panel-note" role="status">
              Released at {hhmm(status.recentlyReleased.start + RELEASE_AFTER)}: nobody checked in for{" "}
              {status.recentlyReleased.private ? "a private meeting" : status.recentlyReleased.title}. The room is free
              again.
            </p>
          )}
        </div>
      </section>

      <aside className="panel-later" aria-labelledby="later-title">
        <h2 id="later-title">Later today</h2>
        {later.length === 0 ? (
          <p>Nothing else booked.</p>
        ) : (
          <ol>
            {later.slice(0, 5).map((b) => (
              <li key={b.id}>
                <span>
                  {hhmm(b.start)}–{hhmm(b.end)}
                </span>
                <span>{b.private ? "Private" : b.title}</span>
              </li>
            ))}
          </ol>
        )}
        <a {...link("/office")} className="panel-back">
          ← Back to the office map
        </a>
      </aside>

      <footer className="panel-actions">
        {status.kind === "waiting" && (
          <>
            <button
              type="button"
              className="p-btn p-primary"
              onClick={() => run({ type: "checkIn", bookingId: status.booking.id }, "Checked in. Enjoy the meeting.")}
            >
              Check in
            </button>
            <button
              type="button"
              className="p-btn"
              onClick={() =>
                run({ type: "release", bookingId: status.booking.id }, "Released. Thanks for freeing the room.")
              }
            >
              We're not using it
            </button>
          </>
        )}
        {status.kind === "busy" && (
          <>
            <button
              type="button"
              className="p-btn"
              onClick={() => run({ type: "extend", bookingId: status.booking.id }, "Extended by 15 minutes.")}
            >
              Extend 15 min
            </button>
            <button
              type="button"
              className="p-btn"
              onClick={() => run({ type: "end", bookingId: status.booking.id }, "Ended. The room is free for others.")}
            >
              End now
            </button>
          </>
        )}
        {status.kind === "soon" && (
          <button
            type="button"
            className="p-btn p-primary"
            onClick={() => run({ type: "checkIn", bookingId: status.next.id }, "Checked in.")}
          >
            Check in early
          </button>
        )}
        {status.kind === "free" &&
          bookable.map((minutes) => (
            <button
              key={minutes}
              type="button"
              className={`p-btn${minutes === 30 ? " p-primary" : ""}`}
              onClick={() =>
                run(
                  { type: "book", roomId: room.id, minutes, title: "Booked at the door" },
                  `Booked for ${minutes} minutes.`,
                )
              }
            >
              Book {minutes} min
            </button>
          ))}
      </footer>
    </main>
  );
}
