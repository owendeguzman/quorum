import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Action } from "../../shared/actions";
import { EQUIPMENT, roomById, type Equipment } from "../../shared/office";
import type { Booking } from "../../shared/schedule";
import { CHECK_IN_OPENS, effectiveEnd, isActiveAt, isCancelled } from "../../shared/status";
import { countdown, hhmm } from "../../shared/time";
import { link } from "../lib/route";
import type { Office } from "../lib/useOffice";
import {
  bookingNote,
  findRooms,
  LOOK_LABEL,
  organizerName,
  todayFor,
  viewAll,
  type Look,
  type RoomView,
} from "../lib/view";

interface Props {
  office: Office;
  notify: (message: string) => void;
}

const LEGEND: Look[] = ["free", "soon", "busy", "waiting", "released", "mine"];
const PEOPLE_OPTIONS = [2, 4, 6, 8];

/** The office floor live: the plan, the selected room's day, finding and booking a room, and your bookings. */
export function OfficePage({ office, notify }: Props) {
  const { now, bookings } = office;
  // Room id of the room shown in the detail card
  const [selected, setSelected] = useState("india");
  const [people, setPeople] = useState(4);
  const [needs, setNeeds] = useState<Equipment[]>(["Screen"]);
  // Scaled down to phone width the plan's text is too small to read or tap, so phones start on the list.
  // Read once on first render: rotating the phone later doesn't switch the view under the user.
  const [layout, setLayout] = useState<"map" | "list">(() =>
    window.matchMedia("(max-width: 640px)").matches ? "list" : "map",
  );

  const views = useMemo(() => viewAll(bookings, now), [bookings, now]);
  const matches = useMemo(() => findRooms(views, people, needs), [views, people, needs]);

  /** Sends an action to the server and shows its refusal reason, or the success message, as a toast. */
  async function run(action: Action, success?: string) {
    const result = await office.act(action);
    notify(result.ok ? (success ?? "Done.") : result.reason);
    return result.ok;
  }

  return (
    <main className="page">
      <section className="main-col" aria-labelledby="plan-title">
        <div className="card">
          <div className="card-head">
            <h1 id="plan-title" style={{ fontSize: 22 }}>
              Floor 3, right now
            </h1>
            <div className="segmented" role="group" aria-label="Show the floor as">
              <button type="button" aria-pressed={layout === "map"} onClick={() => setLayout("map")}>
                Map
              </button>
              <button type="button" aria-pressed={layout === "list"} onClick={() => setLayout("list")}>
                List
              </button>
            </div>
            <ul className="legend" aria-label="Legend">
              {LEGEND.map((look) => (
                <li key={look}>
                  <span className={`swatch look-${look}`} aria-hidden="true" />
                  {LOOK_LABEL[look]}
                </li>
              ))}
            </ul>
          </div>
          {layout === "map" ? (
            <FloorPlan views={views} selected={selected} matches={matches} onSelect={setSelected} />
          ) : (
            <RoomList views={views} selected={selected} matches={matches} onSelect={setSelected} />
          )}
        </div>
        <RoomDetail view={views.find((roomView) => roomView.room.id === selected)!} bookings={bookings} now={now} />
      </section>

      <aside className="side-col" aria-label="Find and manage bookings">
        <MyBookings bookings={bookings} now={now} run={run} />
        <FindRoom
          matches={matches}
          people={people}
          needs={needs}
          setPeople={setPeople}
          toggleNeed={(need) =>
            setNeeds((current) =>
              current.includes(need) ? current.filter((other) => other !== need) : [...current, need],
            )
          }
          book={async (roomId, minutes) => {
            if (await run({ type: "book", roomId, minutes }, `Booked ${roomById(roomId)?.name} for ${minutes} min.`))
              setSelected(roomId);
          }}
        />
      </aside>
    </main>
  );
}

const PLAN_WIDTH = 860;
const PLAN_HEIGHT = 520;

/**
 * The plan is laid out at a fixed 860 x 520 like a drawing, with rooms absolutely positioned, and then
 * scaled (CSS transform) to fit its container instead of reflowing. That way rooms keep their shapes and
 * positions relative to each other on any screen. Never scaled above 1, so text stays crisp.
 */
function useFitWidth(ref: RefObject<HTMLDivElement | null>, width: number): number {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, width]);
  return scale;
}

/** The same rooms as a list: easier to read and tap on a phone. Rooms you could use now come first. */
function RoomList({
  views,
  selected,
  matches,
  onSelect,
}: {
  views: RoomView[];
  selected: string;
  matches: RoomView[];
  onSelect: (id: string) => void;
}) {
  // Most usable first, then biggest first within each state
  const order: Look[] = ["free", "released", "soon", "waiting", "busy", "mine"];
  const sorted = [...views].sort(
    (first, second) =>
      order.indexOf(first.look) - order.indexOf(second.look) || second.room.capacity - first.room.capacity,
  );
  const matchIds = new Set(matches.map((match) => match.room.id));
  return (
    <ul className="room-list">
      {sorted.map((roomView) => (
        <li key={roomView.room.id}>
          <button
            type="button"
            className={`room-row${matchIds.has(roomView.room.id) ? " match" : ""}`}
            aria-pressed={selected === roomView.room.id}
            onClick={() => onSelect(roomView.room.id)}
          >
            <span className={`room-dot look-${roomView.look}`} aria-hidden="true" />
            <span className="room-row-main">
              <span className="room-row-name">
                {roomView.room.name} <span className="muted">· {roomView.room.capacity} seats</span>
              </span>
              <span className="room-row-line">{roomView.line}</span>
            </span>
            <span className={`badge look-${roomView.look}`}>{LOOK_LABEL[roomView.look]}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function FloorPlan({
  views,
  selected,
  matches,
  onSelect,
}: {
  views: RoomView[];
  selected: string;
  matches: RoomView[];
  onSelect: (id: string) => void;
}) {
  const matchIds = new Set(matches.map((match) => match.room.id));
  const frame = useRef<HTMLDivElement>(null);
  const scale = useFitWidth(frame, PLAN_WIDTH);
  return (
    // A transform doesn't change layout size, so the frame's height is set to the scaled height by hand
    <div className="plan-frame" ref={frame} style={{ height: PLAN_HEIGHT * scale }}>
      <div className="plan" style={{ transform: `scale(${scale})` }}>
        <div className="plan-label" style={{ left: 20, top: 190, width: 820, height: 60 }} aria-hidden="true">
          Corridor
        </div>
        <div
          className="plan-label plan-area"
          style={{ left: 480, top: 270, width: 360, height: 230 }}
          aria-hidden="true"
        >
          Open workspace · 24 desks
        </div>
        {views.map((roomView) => {
          const { x: left, y: top, w: width, h: height } = roomView.room.plan;
          const isMatch = matchIds.has(roomView.room.id);
          return (
            <button
              key={roomView.room.id}
              type="button"
              className={`room look-${roomView.look}${isMatch ? " match" : ""}`}
              style={{ left, top, width, height }}
              aria-pressed={selected === roomView.room.id}
              aria-label={`${roomView.room.name}, ${roomView.room.capacity} people, ${LOOK_LABEL[roomView.look]}${isMatch ? ", matches your search" : ""}. ${roomView.line}`}
              onClick={() => onSelect(roomView.room.id)}
            >
              <span className="room-top">
                <span className="room-name">{roomView.room.name}</span>
                <span className="room-cap">{roomView.room.capacity}p</span>
              </span>
              {/* Phone booths are too narrow for the full line */}
              <span className="room-line">{width < 100 ? roomView.short : roomView.line}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RoomDetail({ view, bookings, now }: { view: RoomView; bookings: Booking[]; now: number }) {
  const today = todayFor(bookings, view.room.id, now);
  return (
    <section className="card detail" aria-labelledby="detail-title">
      <div className="detail-facts">
        <span className="muted" style={{ fontSize: 12 }}>
          Selected room
        </span>
        <h2 id="detail-title" style={{ fontSize: 20 }}>
          {view.room.name}
        </h2>
        <span>
          {view.room.capacity} people · {view.room.equipment.join(", ")}
        </span>
        <span className={`badge look-${view.look}`}>{LOOK_LABEL[view.look]}</span>
        <a {...link(`/panel/${view.room.id}`)} style={{ marginTop: 6, fontWeight: 500 }}>
          Open its door panel →
        </a>
      </div>
      <div className="timeline">
        <span className="muted" style={{ fontSize: 12 }}>
          Today
        </span>
        {today.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Nothing booked today.
          </p>
        ) : (
          <ol>
            {today.map((booking) => {
              const past = effectiveEnd(booking) <= now;
              const current = isActiveAt(booking, now);
              return (
                <li key={booking.id} className={`slot${current ? " now" : ""}${past ? " past" : ""}`}>
                  <span className="slot-time">
                    {hhmm(booking.start)}–{hhmm(booking.end)}
                  </span>
                  <span>
                    {booking.private ? "Private" : booking.title}
                    {organizerName(booking) && <span className="muted"> · {organizerName(booking)}</span>}
                  </span>
                  <span className="slot-note">{bookingNote(booking, now)}</span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

function FindRoom(props: {
  matches: RoomView[];
  people: number;
  needs: Equipment[];
  setPeople: (count: number) => void;
  toggleNeed: (need: Equipment) => void;
  book: (roomId: string, minutes: number) => void;
}) {
  const { matches, people, needs } = props;
  return (
    <section className="card" aria-labelledby="find-title">
      <h2 id="find-title" style={{ fontSize: 20 }}>
        Find a room now
      </h2>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span id="people-label" className="field-label">
          How many people?
        </span>
        <div className="people" role="group" aria-labelledby="people-label">
          {PEOPLE_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              className="btn pill"
              aria-pressed={people === count}
              onClick={() => props.setPeople(count)}
            >
              {count === 8 ? "8+" : count}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span id="needs-label" className="field-label">
          Needs
        </span>
        <div className="needs" role="group" aria-labelledby="needs-label">
          {EQUIPMENT.map((need) => (
            <button
              key={need}
              type="button"
              className="btn pill"
              aria-pressed={needs.includes(need)}
              onClick={() => props.toggleNeed(need)}
            >
              {need}
            </button>
          ))}
        </div>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }} aria-live="polite">
        {matches.length
          ? `${matches.length} ${matches.length === 1 ? "room fits" : "rooms fit"}, smallest first so big rooms stay free for big groups.`
          : "Nothing free fits right now. Try fewer needs, or speed up the clock."}
      </p>
      <ul className="results">
        {matches.slice(0, 4).map((match, rank) => (
          <li key={match.room.id} className={`result${rank === 0 ? " best" : ""}`}>
            <div className="result-head">
              <span className="result-name">{match.room.name}</span>
              {rank === 0 && <span className="best-tag">Best fit</span>}
            </div>
            <span style={{ fontSize: 13, color: "var(--ink-2)" }}>
              {match.room.capacity} seats · {match.room.equipment.join(", ")}
            </span>
            <span className="free-text">{match.line}</span>
            <div className="book-row">
              {[15, 30, 60]
                // Only offer lengths that end before the room's next booking
                .filter((minutes) => minutes <= match.freeFor)
                .map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    className={`btn btn-small${minutes === 30 ? " btn-outline" : ""}`}
                    onClick={() => props.book(match.room.id, minutes)}
                  >
                    Book {minutes} min
                  </button>
                ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MyBookings({
  bookings,
  now,
  run,
}: {
  bookings: Booking[];
  now: number;
  run: (action: Action, success?: string) => Promise<boolean>;
}) {
  // Bookings made by visitors in this sandbox that haven't ended yet
  const mine = bookings.filter(
    (booking) => booking.source === "you" && !isCancelled(booking) && effectiveEnd(booking) > now,
  );
  if (mine.length === 0) return null;
  return (
    <section className="card mine-card" aria-labelledby="mine-title">
      <h2 id="mine-title" style={{ fontSize: 18 }}>
        Your bookings
      </h2>
      {mine.map((booking) => {
        const room = roomById(booking.roomId)!;
        // checkInAt can be a planned time still in the future, so it only counts once the clock passes it
        const checkedIn = booking.checkInAt !== null && booking.checkInAt <= now;
        const canCheckIn = !checkedIn && now >= booking.start - CHECK_IN_OPENS;
        const started = now >= booking.start;
        return (
          <div key={booking.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <strong style={{ fontSize: 15 }}>
              {room.name} · {hhmm(booking.start)}–{hhmm(booking.end)}
            </strong>
            {/* Rooms are released 10 minutes after the start if nobody checks in */}
            <span className="muted" style={{ fontSize: 13 }}>
              {checkedIn
                ? `Checked in at ${hhmm(booking.checkInAt!)}. Ending early frees the room for others.`
                : `Check in within ${countdown(booking.start + 10 - now)}, here or on the door panel, or the room is released.`}
            </span>
            <div className="book-row">
              {canCheckIn && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => run({ type: "checkIn", bookingId: booking.id }, "Checked in.")}
                >
                  Check in
                </button>
              )}
              {checkedIn && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => run({ type: "end", bookingId: booking.id }, "Ended. The room is free again.")}
                >
                  End now
                </button>
              )}
              {!started && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => run({ type: "cancel", bookingId: booking.id }, "Cancelled.")}
                >
                  Cancel
                </button>
              )}
              {started && !checkedIn && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => run({ type: "release", bookingId: booking.id }, "Released.")}
                >
                  Not needed
                </button>
              )}
            </div>
            <a {...link(`/panel/${room.id}`)} style={{ fontSize: 13 }}>
              Open {room.name}'s door panel →
            </a>
          </div>
        );
      })}
    </section>
  );
}
