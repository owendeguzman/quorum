import { useEffect } from "react";
import { roomById } from "../shared/office";
import { Header } from "./components/Header";
import { navigate, useRoute } from "./lib/route";
import { useSession, type Session, type SessionApi } from "./lib/session";
import { useOffice } from "./lib/useOffice";
import { useToast } from "./lib/useToast";
import { FacilitiesPage } from "./pages/FacilitiesPage";
import { HealthPage } from "./pages/HealthPage";
import { OfficePage } from "./pages/OfficePage";
import { PanelPage } from "./pages/PanelPage";
import { PanelsPage } from "./pages/PanelsPage";
import { SignInPage } from "./pages/SignInPage";

/** Sign in first (or try the demo), then the office. */
export function App() {
  const auth = useSession();
  if (auth.loading)
    return (
      <p className="muted" style={{ padding: 40 }}>
        Opening Quorum…
      </p>
    );
  if (!auth.session) return <SignInPage auth={auth} />;
  return <OfficeApp session={auth.session} auth={auth} />;
}

/** One live office, shown as the map, the door panels, or the facilities numbers. */
function OfficeApp({ session, auth }: { session: Session; auth: SessionApi }) {
  const path = useRoute();
  const office = useOffice();
  const toast = useToast();

  // "/" has no page of its own, and only facilities managers may open /facilities: send both to the map
  useEffect(() => {
    if (path === "/" || (path === "/facilities" && session.role !== "facilities")) navigate("/office");
  }, [path, session.role]);

  // /panel/<roomId> shows that room's door panel
  const panelRoomId = path.match(/^\/panel\/([a-z]+)$/)?.[1];
  const room = panelRoomId ? roomById(panelRoomId) : undefined;

  useEffect(() => {
    const pageName = room
      ? room.name
      : path === "/panels"
        ? "Door panels"
        : path === "/facilities"
          ? "Facilities"
          : path === "/health"
            ? "Meeting health"
            : "Office";
    document.title = `${pageName} · Quorum`;
  }, [room, path]);

  if (!office.ready)
    return (
      <p className="muted" style={{ padding: 40 }}>
        Opening the office…
      </p>
    );

  const toastView = toast.message && (
    <div className="toast" role="status">
      {toast.message}
    </div>
  );

  // A door panel is a full-screen kiosk, so it has no header
  if (room)
    return (
      <>
        <PanelPage office={office} room={room} notify={toast.show} />
        {toastView}
      </>
    );

  return (
    <>
      <Header office={office} path={path} session={session} onSignOut={auth.signOut} />
      {path === "/panels" ? (
        <PanelsPage office={office} />
      ) : path === "/health" ? (
        <HealthPage office={office} session={session} />
      ) : path === "/facilities" && session.role === "facilities" ? (
        <FacilitiesPage office={office} notify={toast.show} />
      ) : (
        <OfficePage office={office} notify={toast.show} />
      )}
      {/* A plain link, not link(): the privacy page is a static file outside the app */}
      <footer className="app-footer">
        <a className="small-print" href="/privacy">
          Privacy
        </a>
      </footer>
      {toastView}
    </>
  );
}
