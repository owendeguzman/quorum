import { useMemo } from "react";
import { link } from "../lib/route";
import type { Office } from "../lib/useOffice";
import { LOOK_LABEL, viewAll } from "../lib/view";

/**
 * Every room's door panel, to open on a tablet (or in another browser tab to watch it update live as you
 * book on the map).
 */
export function PanelsPage({ office }: { office: Office }) {
  const views = useMemo(() => viewAll(office.bookings, office.now), [office.bookings, office.now]);
  return (
    <main className="page" style={{ flexDirection: "column" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h1 style={{ fontSize: 26 }}>Door panels</h1>
        <p className="muted" style={{ margin: 0 }}>
          Each room has a tablet by its door. Open one in a new tab, then book or check in on the map: the panel updates
          within a second.
        </p>
      </div>
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
          gap: 12,
          width: "100%",
        }}
      >
        {views.map((roomView) => (
          <li key={roomView.room.id}>
            <a
              {...link(`/panel/${roomView.room.id}`)}
              className="card"
              style={{ textDecoration: "none", color: "inherit", gap: 8, height: "100%" }}
            >
              <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <strong style={{ fontFamily: "var(--display)", fontSize: 18 }}>{roomView.room.name}</strong>
                <span className="muted" style={{ fontSize: 13 }}>
                  {roomView.room.capacity} seats
                </span>
              </span>
              <span className={`badge look-${roomView.look}`}>{LOOK_LABEL[roomView.look]}</span>
              <span style={{ fontSize: 13, color: "var(--ink-2)" }}>{roomView.line}</span>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
