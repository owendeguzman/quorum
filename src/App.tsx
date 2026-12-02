import { useEffect } from "react";
import { roomById } from "../shared/office";
import { Header } from "./components/Header";
import { navigate, useRoute } from "./lib/route";
import { useOffice } from "./lib/useOffice";
import { useToast } from "./lib/useToast";
import { OfficePage } from "./pages/OfficePage";
import { PanelPage } from "./pages/PanelPage";
import { PanelsPage } from "./pages/PanelsPage";

/** One live office, shown as the map, a list of door panels, or one door panel full screen. */
export function App() {
  const path = useRoute();
  const office = useOffice();
  const toast = useToast();

  useEffect(() => {
    if (path === "/") navigate("/office");
  }, [path]);

  const panelRoom = path.match(/^\/panel\/([a-z]+)$/)?.[1];
  const room = panelRoom ? roomById(panelRoom) : undefined;

  useEffect(() => {
    document.title = room ? `${room.name} · Quorum` : path === "/panels" ? "Door panels · Quorum" : "Office · Quorum";
  }, [room, path]);

  if (!office.ready)
    return (
      <p className="muted" style={{ padding: 40 }}>
        Opening the office…
      </p>
    );

  // A door panel is a full-screen kiosk: no header
  if (room)
    return (
      <>
        <PanelPage office={office} room={room} notify={toast.show} />
        {toast.message && (
          <div className="toast" role="status">
            {toast.message}
          </div>
        )}
      </>
    );

  return (
    <>
      <Header office={office} path={path} />
      {path === "/panels" ? <PanelsPage office={office} /> : <OfficePage office={office} notify={toast.show} />}
      {toast.message && (
        <div className="toast" role="status">
          {toast.message}
        </div>
      )}
    </>
  );
}
