import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { FacilitiesStats, Period } from "../../shared/stats";
import { DAYS } from "../../shared/time";
import type { Office } from "../lib/useOffice";

type Stats = FacilitiesStats & { hourlyCost: number };

const REFRESH_MS = 3000;

const hours = (minutes: number) => {
  const h = minutes / 60;
  return h >= 10 ? `${Math.round(h)} h` : `${(Math.round(h * 10) / 10).toLocaleString("en-GB")} h`;
};
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

/** Light-to-dark blue for the heat map; each step is darker, so it reads without colour too. */
function heatColour(share: number): { background: string; color: string } {
  const stops = [
    [214, 223, 243],
    [47, 91, 211],
    [20, 44, 107],
  ];
  const t = Math.min(1, share / 0.8);
  const [a, b, k] = t < 0.6 ? [stops[0], stops[1], t / 0.6] : [stops[1], stops[2], (t - 0.6) / 0.4];
  const rgb = a.map((x, i) => Math.round(x + (b[i] - x) * k));
  return { background: `rgb(${rgb.join(",")})`, color: t > 0.45 ? "#fff" : "var(--ink-2)" };
}

/**
 * Where room time goes, for the facilities manager. The numbers come from the server (only the
 * facilities role may read them) and refresh every few seconds, so they grow as the office clock runs.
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

  // Reload on a timer, and straight away when someone books or checks in
  useEffect(() => {
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, office.bookings.length]);

  async function saveCost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const kr = Number(new FormData(event.currentTarget).get("cost"));
    const response = await fetch("/api/facilities/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hourlyCost: kr }),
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

  const maxBooked = Math.max(1, ...stats.rooms.map((r) => r.bookedMinutes));
  const byWaste = [...stats.rooms].sort((a, b) => b.bookedMinutes - b.usedMinutes - (a.bookedMinutes - a.usedMinutes));
  const sizing = [...stats.rooms]
    .filter((r) => r.bookings > 0)
    .sort((a, b) => b.underHalfShare * b.capacity - a.underHalfShare * a.capacity);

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
            {byWaste.map((r) => {
              const unused = r.bookedMinutes - r.usedMinutes;
              const wasteful = r.bookedMinutes > 0 && unused / r.bookedMinutes > 0.35;
              return (
                <li key={r.roomId}>
                  <span className="bar-name">
                    {r.name} <span className="muted">{r.capacity}p</span>
                  </span>
                  <span
                    className="bar-track"
                    role="img"
                    aria-label={`${r.name}: booked ${hours(r.bookedMinutes)}, used ${hours(r.usedMinutes)}`}
                  >
                    <span className="bar-booked" style={{ width: `${(r.bookedMinutes / maxBooked) * 100}%` }} />
                    <span className="bar-used" style={{ width: `${(r.usedMinutes / maxBooked) * 100}%` }} />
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
                  {stats.heat[0].map((_, h) => (
                    <th key={h} scope="col">
                      {String(8 + h).padStart(2, "0")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.heat.map((row, d) => (
                  <tr key={d}>
                    <th scope="row">{DAYS[d]}</th>
                    {row.map((share, h) =>
                      share === null ? (
                        <td key={h} className="heat-empty" aria-label={`${DAYS[d]} ${8 + h}:00, not yet`} />
                      ) : (
                        <td
                          key={h}
                          style={heatColour(share)}
                          title={`${DAYS[d]} ${String(8 + h).padStart(2, "0")}:00, ${Math.round(share * 100)}% of rooms in use`}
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
              {sizing.map((r) => (
                <tr key={r.roomId}>
                  <td className="strong">{r.name}</td>
                  <td>{r.capacity}</td>
                  <td>{r.typicalGroup ? `${r.typicalGroup} ${r.typicalGroup === 1 ? "person" : "people"}` : "–"}</td>
                  <td className={r.bookings >= 3 && r.underHalfShare >= 0.5 && r.capacity >= 6 ? "warn" : undefined}>
                    {r.bookings >= 3 ? `${Math.round(r.underHalfShare * 100)}% of meetings` : "–"}
                  </td>
                  <td>{r.suggestion}</td>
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
