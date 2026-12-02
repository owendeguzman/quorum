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
  const [selected, setSelected] = useState("india");
  const [people, setPeople] = useState(4);
  const [needs, setNeeds] = useState<Equipment[]>(["Screen"]);
  // On a phone the plan would be too small to read, so the list is the default there
  const [layout, setLayout] = useState<"map" | "list">(() =>
    window.matchMedia("(max-width: 640px)").matches ? "list" : "map",
  );

  const views = useMemo(() => viewAll(bookings, now), [bookings, now]);
  const matches = useMemo(() => findRooms(views, people, needs), [views, people, needs]);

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
        <RoomDetail view={views.find((v) => v.room.id === selected)!} bookings={bookings} now={now} />
      </section>

      <aside className="side-col" aria-label="Find and manage bookings">
        <MyBookings bookings={bookings} now={now} run={run} />
        <FindRoom
          matches={matches}
          people={people}
          needs={needs}
          setPeople={setPeople}
          toggleNeed={(n) => setNeeds((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]))}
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
 * The plan is drawn at a fixed 860 × 520, like a drawing, and scaled to fit the space it's given, so the
 * rooms keep their shapes and positions on any screen. Never scaled up, so text stays crisp.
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
  const order: Look[] = ["free", "released", "soon", "waiting", "busy", "mine"];
  const sorted = [...views].sort(
    (a, b) => order.indexOf(a.look) - order.indexOf(b.look) || b.room.capacity - a.room.capacity,
  );
  const matchIds = new Set(matches.map((m) => m.room.id));
  return (
    <ul className="room-list">
      {sorted.map((v) => (
        <li key={v.room.id}>
          <button
            type="button"
            className={`room-row${matchIds.has(v.room.id) ? " match" : ""}`}
            aria-pressed={selected === v.room.id}
            onClick={() => onSelect(v.room.id)}
          >
            <span className={`room-dot look-${v.look}`} aria-hidden="true" />
            <span className="room-row-main">
              <span className="room-row-name">
                {v.room.name} <span className="muted">· {v.room.capacity} seats</span>
              </span>
              <span className="room-row-line">{v.line}</span>
            </span>
            <span className={`badge look-${v.look}`}>{LOOK_LABEL[v.look]}</span>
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
  const matchIds = new Set(matches.map((m) => m.room.id));
  const frame = useRef<HTMLDivElement>(null);
  const scale = useFitWidth(frame, PLAN_WIDTH);
  return (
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
        {views.map((v) => {
          const { x, y, w, h } = v.room.plan;
          const isMatch = matchIds.has(v.room.id);
          return (
            <button
              key={v.room.id}
              type="button"
              className={`room look-${v.look}${isMatch ? " match" : ""}`}
              style={{ left: x, top: y, width: w, height: h }}
              aria-pressed={selected === v.room.id}
              aria-label={`${v.room.name}, ${v.room.capacity} people, ${LOOK_LABEL[v.look]}${isMatch ? ", matches your search" : ""}. ${v.line}`}
              onClick={() => onSelect(v.room.id)}
            >
              <span className="room-top">
                <span className="room-name">{v.room.name}</span>
                <span className="room-cap">{v.room.capacity}p</span>
              </span>
              <span className="room-line">{w < 100 ? v.short : v.line}</span>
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
            {today.map((b) => {
              const past = effectiveEnd(b) <= now;
              const current = isActiveAt(b, now);
              return (
                <li key={b.id} className={`slot${current ? " now" : ""}${past ? " past" : ""}`}>
                  <span className="slot-time">
                    {hhmm(b.start)}–{hhmm(b.end)}
                  </span>
                  <span>
                    {b.private ? "Private" : b.title}
                    {organizerName(b) && <span className="muted"> · {organizerName(b)}</span>}
                  </span>
                  <span className="slot-note">{bookingNote(b, now)}</span>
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
  setPeople: (n: number) => void;
  toggleNeed: (n: Equipment) => void;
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
          {PEOPLE_OPTIONS.map((n) => (
            <button
              key={n}
              type="button"
              className="btn pill"
              aria-pressed={people === n}
              onClick={() => props.setPeople(n)}
            >
              {n === 8 ? "8+" : n}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span id="needs-label" className="field-label">
          Needs
        </span>
        <div className="needs" role="group" aria-labelledby="needs-label">
          {EQUIPMENT.map((n) => (
            <button
              key={n}
              type="button"
              className="btn pill"
              aria-pressed={needs.includes(n)}
              onClick={() => props.toggleNeed(n)}
            >
              {n}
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
        {matches.slice(0, 4).map((m, i) => (
          <li key={m.room.id} className={`result${i === 0 ? " best" : ""}`}>
            <div className="result-head">
              <span className="result-name">{m.room.name}</span>
              {i === 0 && <span className="best-tag">Best fit</span>}
            </div>
            <span style={{ fontSize: 13, color: "var(--ink-2)" }}>
              {m.room.capacity} seats · {m.room.equipment.join(", ")}
            </span>
            <span className="free-text">{m.line}</span>
            <div className="book-row">
              {[15, 30, 60]
                .filter((minutes) => minutes <= m.freeFor)
                .map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    className={`btn btn-small${minutes === 30 ? " btn-outline" : ""}`}
                    onClick={() => props.book(m.room.id, minutes)}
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
  const mine = bookings.filter((b) => b.source === "you" && !isCancelled(b) && effectiveEnd(b) > now);
  if (mine.length === 0) return null;
  return (
    <section className="card mine-card" aria-labelledby="mine-title">
      <h2 id="mine-title" style={{ fontSize: 18 }}>
        Your bookings
      </h2>
      {mine.map((b) => {
        const room = roomById(b.roomId)!;
        const checkedIn = b.checkInAt !== null && b.checkInAt <= now;
        const canCheckIn = !checkedIn && now >= b.start - CHECK_IN_OPENS;
        const started = now >= b.start;
        return (
          <div key={b.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <strong style={{ fontSize: 15 }}>
              {room.name} · {hhmm(b.start)}–{hhmm(b.end)}
            </strong>
            <span className="muted" style={{ fontSize: 13 }}>
              {checkedIn
                ? `Checked in at ${hhmm(b.checkInAt!)}. Ending early frees the room for others.`
                : `Check in within ${countdown(b.start + 10 - now)}, here or on the door panel, or the room is released.`}
            </span>
            <div className="book-row">
              {canCheckIn && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => run({ type: "checkIn", bookingId: b.id }, "Checked in.")}
                >
                  Check in
                </button>
              )}
              {checkedIn && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => run({ type: "end", bookingId: b.id }, "Ended. The room is free again.")}
                >
                  End now
                </button>
              )}
              {!started && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => run({ type: "cancel", bookingId: b.id }, "Cancelled.")}
                >
                  Cancel
                </button>
              )}
              {started && !checkedIn && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => run({ type: "release", bookingId: b.id }, "Released.")}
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
