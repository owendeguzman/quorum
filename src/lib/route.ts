import { useEffect, useState, type MouseEvent } from "react";

/**
 * A tiny router. The app only has a handful of fixed addresses plus /panel/<roomId>, so a router library
 * would add more than it saves. The current path is the state: links call navigate(), which pushes a
 * history entry and fires popstate, and the back button fires popstate on its own.
 */
export function useRoute(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const onPathChange = () => setPath(location.pathname);
    window.addEventListener("popstate", onPathChange);
    return () => window.removeEventListener("popstate", onPathChange);
  }, []);
  return path;
}

export function navigate(to: string) {
  if (to === location.pathname) return;
  history.pushState(null, "", to);
  // pushState doesn't fire popstate by itself, so fire it to let useRoute() pick up the new path
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

/** Props for an <a> that navigates inside the app without reloading the page. */
export function link(to: string) {
  return {
    href: to,
    onClick: (event: MouseEvent) => {
      // Leave modified and non-left clicks to the browser, so "open in new tab" still works
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      navigate(to);
    },
  };
}
