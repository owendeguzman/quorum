import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { FacilitiesStats, Period } from "../../shared/stats";
import { DAYS } from "../../shared/time";
import type { Office } from "../lib/useOffice";

type Stats = FacilitiesStats & { hourlyCost: number };

const REFRESH_MS = 3000;
/** The first column of the heat map is 08:00. */
const FIRST_HOUR = 8;

/** "1.5 h" under ten hours, whole hours above that. */
const hours = (minutes: number) => {
  const hourCount = minutes / 60;
  return hourCount >= 10
    ? `${Math.round(hourCount)} h`
    : `${(Math.round(hourCount * 10) / 10).toLocaleString("en-GB")} h`;
};
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

/**
 * Light-to-dark blue for the heat map. Darkness grows with the share, so it reads without colour too.
 * 80% of rooms in use already counts as the darkest, so a busy hour stands out without needing 100%.
 */
function heatColour(share: number): { background: string; color: string } {
  const stops = [
    [214, 223, 243],
    [47, 91, 211],
    [20, 44, 107],
  ];
  const intensity = Math.min(1, share / 0.8);
  // Blend between the first two stops up to 0.6, then between the last two
  const [fromColour, toColour, blend] =
    intensity < 0.6 ? [stops[0], stops[1], intensity / 0.6] : [stops[1], stops[2], (intensity - 0.6) / 0.4];
  const rgb = fromColour.map((channel, index) => Math.round(channel + (toColour[index] - channel) * blend));
  // White text once the cell is dark enough to keep the number readable
  return { background: `rgb(${rgb.join(",")})`, color: intensity > 0.45 ? "#fff" : "var(--ink-2)" };
}

/**
 * Where room time goes, for the facilities manager. The numbers are computed on the server (only the
 * facilities role may read them), and this page polls for them so they grow as the office clock runs.
 */
export function FacilitiesPage({ office, notify }: { office: Office; notify: (message: string) => void }) {
  const [period, setPeriod] = useState<Period>("today");
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/facilities/stats?period=${period}`);
    const data = (await response.json()) as Stats & { reason?: string };
    if (!response.ok) setError(data.reason ?? "Couldn't load the numbers.");
    else {
      setStats(data);
      setError(null);
    }
  }, [period]);

  // Poll every REFRESH_MS. Changing the period (via load) or the number of bookings restarts the effect, so
  // a new booking shows up at once instead of on the next tick.
  useEffect(() => {
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, office.bookings.length]);

  async function saveCost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hourlyCostKr = Number(new FormData(event.currentTarget).get("cost"));
    const response = await fetch("/api/facilities/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hourlyCost: hourlyCostKr }),
    });
    const result = (await response.json()) as { ok: boolean; reason?: string };
    notify(result.ok ? "Saved." : (result.reason ?? "Couldn't save."));
    if (result.ok) void load();
  }

  if (error)
    return (
      <main className="page">
        <p className="card">{error}</p>
      </main>
    );
  if (!stats)
    return (
      <main className="page">
        <p className="muted">Counting…</p>
      </main>
    );

  // Bars are scaled to the most-booked room (at least 1 to avoid dividing by zero)
  const maxBooked = Math.max(1, ...stats.rooms.map((roomStats) => roomStats.bookedMinutes));
  const unusedMinutes = (roomStats: Stats["rooms"][number]) => roomStats.bookedMinutes - roomStats.usedMinutes;
  // Most unused time first
  const byWaste = [...stats.rooms].sort((first, second) => unusedMinutes(second) - unusedMinutes(first));
  // Big rooms that are often half empty first: they are the best candidates to split or swap
  const sizing = [...stats.rooms]
    .filter((roomStats) => roomStats.bookings > 0)
    .sort((first, second) => second.underHalfShare * second.capacity - first.underHalfShare * first.capacity);

  return (
    <main className="page facilities">
      <div className="page-head">
        <div>
          <h1 style={{ fontSize: 26 }}>Where room time goes</h1>
          <p className="muted" style={{ margin: 0 }}>
            Booked time compared with time someone was actually in the room, up to now.
          </p>
        </div>
        <div className="segmented" role="group" aria-label="Period">
          <button type="button" aria-pressed={period === "today"} onClick={() => setPeriod("today")}>
            Today
          </button>
          <button type="button" aria-pressed={period === "week"} onClick={() => setPeriod("week")}>
            This week so far
          </button>
        </div>
      </div>

      <ul className="kpis">
        <li className="card kpi">
          <span className="muted">Booked</span>
          <strong>{hours(stats.bookedMinutes)}</strong>
          <span>{stats.bookings} bookings across 12 rooms</span>
        </li>
        <li className="card kpi">
          <span className="muted">Actually used</span>
          <strong>{percent(stats.usedMinutes, stats.bookedMinutes)}</strong>
          <span>{hours(stats.usedMinutes)} with someone checked in</span>
        </li>
        <li className="card kpi">
          <span className="muted">No-shows</span>
          <strong>{percent(stats.ghosts, stats.bookings)}</strong>
          <span>{stats.ghosts} bookings nobody came to</span>
        </li>
        <li className="card kpi">
          <span className="muted">Given back</span>
          <strong>{hours(stats.givenBackMinutes)}</strong>
          <span>released automatically; {hours(stats.rebookedMinutes)} then used by others</span>
        </li>
      </ul>

      <div className="facilities-grid">
        <section className="card" aria-labelledby="rooms-title">
          <div className="card-head">
            <h2 id="rooms-title" style={{ fontSize: 18 }}>
              Booked vs used, per room
            </h2>
            <span className="legend">
              <span className="legend-item">
                <span className="swatch bar-booked" aria-hidden="true" />
                Booked
              </span>
              <span className="legend-item">
                <span className="swatch bar-used" aria-hidden="true" />
                Used
              </span>
            </span>
          </div>
          <ol className="bars">
            {byWaste.map((roomStats) => {
              const unused = unusedMinutes(roomStats);
              // Flag rooms where more than 35% of the booked time went unused
              const wasteful = roomStats.bookedMinutes > 0 && unused / roomStats.bookedMinutes > 0.35;
              return (
                <li key={roomStats.roomId}>
                  <span className="bar-name">
                    {roomStats.name} <span className="muted">{roomStats.capacity}p</span>
                  </span>
                  <span
                    className="bar-track"
                    role="img"
                    aria-label={`${roomStats.name}: booked ${hours(roomStats.bookedMinutes)}, used ${hours(roomStats.usedMinutes)}`}
                  >
                    <span className="bar-booked" style={{ width: `${(roomStats.bookedMinutes / maxBooked) * 100}%` }} />
                    <span className="bar-used" style={{ width: `${(roomStats.usedMinutes / maxBooked) * 100}%` }} />
                  </span>
                  <span className={`bar-waste${wasteful ? " high" : ""}`}>{hours(unused)} unused</span>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="card" aria-labelledby="heat-title">
          <h2 id="heat-title" style={{ fontSize: 18 }}>
            Busiest hours
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Share of rooms in use each hour, this week. Darker is busier; empty cells haven't happened yet.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table className="heat">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Day</span>
                  </th>
                  {stats.heat[0].map((_, hourIndex) => (
                    <th key={hourIndex} scope="col">
                      {String(FIRST_HOUR + hourIndex).padStart(2, "0")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.heat.map((row, dayIndex) => (
                  <tr key={dayIndex}>
                    <th scope="row">{DAYS[dayIndex]}</th>
                    {/* null means that hour hasn't happened yet on the office clock */}
                    {row.map((share, hourIndex) =>
                      share === null ? (
                        <td
                          key={hourIndex}
                          className="heat-empty"
                          aria-label={`${DAYS[dayIndex]} ${FIRST_HOUR + hourIndex}:00, not yet`}
                        />
                      ) : (
                        <td
                          key={hourIndex}
                          style={heatColour(share)}
                          title={`${DAYS[dayIndex]} ${String(FIRST_HOUR + hourIndex).padStart(2, "0")}:00, ${Math.round(share * 100)}% of rooms in use`}
                        >
                          {Math.round(share * 100)}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card" aria-labelledby="size-title">
        <h2 id="size-title" style={{ fontSize: 18 }}>
          Right-sizing
        </h2>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Room</th>
                <th scope="col">Seats</th>
                <th scope="col">Typical group</th>
                <th scope="col">Half empty or more</th>
                <th scope="col">Suggestion</th>
              </tr>
            </thead>
            <tbody>
              {/* Group size and "half empty" are only shown with 3+ bookings, fewer is not a pattern yet */}
              {sizing.map((roomStats) => (
                <tr key={roomStats.roomId}>
                  <td className="strong">{roomStats.name}</td>
                  <td>{roomStats.capacity}</td>
                  <td>
                    {roomStats.typicalGroup
                      ? `${roomStats.typicalGroup} ${roomStats.typicalGroup === 1 ? "person" : "people"}`
                      : "–"}
                  </td>
                  <td
                    className={
                      roomStats.bookings >= 3 && roomStats.underHalfShare >= 0.5 && roomStats.capacity >= 6
                        ? "warn"
                        : undefined
                    }
                  >
                    {roomStats.bookings >= 3 ? `${Math.round(roomStats.underHalfShare * 100)}% of meetings` : "–"}
                  </td>
                  <td>{roomStats.suggestion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card settings" aria-labelledby="settings-title">
        <h2 id="settings-title" style={{ fontSize: 18 }}>
          Settings
        </h2>
        <form className="form form-inline" onSubmit={saveCost}>
          <label>
            Cost of an hour of someone's time (kr)
            <input name="cost" type="number" min={100} max={5000} step={1} defaultValue={stats.hourlyCost} required />
          </label>
          <button type="submit" className="btn">
            Save
          </button>
        </form>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Used to show what meetings cost. Rooms are released 10 minutes after the start if nobody checks in.
        </p>
      </section>
    </main>
  );
}
