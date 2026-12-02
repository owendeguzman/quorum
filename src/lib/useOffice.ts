import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyActions, type Action, type Check, type StoredAction } from "../../shared/actions";
import type { ServerMessage } from "../../shared/messages";
import { DEMO_SEED, generateWeek } from "../../shared/schedule";
import { weekMinuteFromWork, workNow, type OfficeClock } from "../../shared/time";

// The simulated week is generated from a fixed seed, so it is identical on the client and the server and
// never has to be sent over the wire. Only what visitors changed (the actions) travels.
const week = generateWeek(DEMO_SEED);
/** How often the office clock on screen is recomputed. */
const TICK_MS = 250;
/** Keeps the WebSocket from being closed as idle by proxies. */
const PING_MS = 25_000;
/** Reconnect backoff: 500 ms, 1 s, 2 s, 4 s... capped at 10 s. */
const RETRY_BASE_MS = 500;
const RETRY_MAX_MS = 10_000;

async function post(path: string, body: unknown): Promise<Check> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await response.json()) as Check;
  } catch {
    return { ok: false, reason: "Couldn't reach the office. Check your connection." };
  }
}

/**
 * The live office, shared by every screen.
 *
 * The server sends two things: the office clock (a start point and a speed) and the list of actions
 * visitors have taken (book, check in, end...). Bookings are rebuilt here by replaying those actions on
 * top of the generated week, and the office time is worked out locally from the clock every TICK_MS.
 * Updates arrive over a WebSocket, so a booking made on the map shows up on a door panel in another tab
 * straight away.
 */
export function useOffice() {
  const [clock, setClock] = useState<OfficeClock | null>(null);
  const [actions, setActions] = useState<StoredAction[]>([]);
  const [connected, setConnected] = useState(false);
  // Server time minus browser time. The clock is anchored to the server's Date.now(), so adding this keeps
  // the office time right even if the visitor's computer clock is off.
  const serverOffset = useRef(0);
  const [realNow, setRealNow] = useState(Date.now());

  // Every message except pong carries serverNow, which refreshes the offset
  const receive = useCallback((message: ServerMessage) => {
    if (message.type === "pong") return;
    serverOffset.current = message.serverNow - Date.now();
    if (message.type === "snapshot") {
      setClock(message.clock);
      setActions(message.actions);
    } else if (message.type === "clock") {
      setClock(message.clock);
    } else if (message.type === "action") {
      setActions((current) => [...current, message.action]);
    }
  }, []);

  const loadState = useCallback(async () => {
    const response = await fetch("/api/state");
    receive((await response.json()) as ServerMessage);
  }, [receive]);

  // Load the state over HTTP first (that response also sets the sandbox cookie the WebSocket needs), then
  // stay connected, reconnecting with exponential backoff if the socket drops.
  useEffect(() => {
    let socket: WebSocket | null = null;
    let pingTimer = 0;
    let retryTimer = 0;
    // Set on unmount so a closing socket doesn't schedule another reconnect
    let stopped = false;

    const connect = (attempt: number) => {
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${protocol}//${location.host}/api/live`);
      socket.onopen = () => {
        setConnected(true);
        // A successful connection resets the backoff
        attempt = 0;
        pingTimer = window.setInterval(() => socket?.send("ping"), PING_MS);
      };
      socket.onmessage = (event) => receive(JSON.parse(event.data as string) as ServerMessage);
      socket.onclose = () => {
        setConnected(false);
        clearInterval(pingTimer);
        if (!stopped) {
          const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** attempt);
          retryTimer = window.setTimeout(() => connect(attempt + 1), delay);
        }
      };
    };

    loadState()
      .then(() => !stopped && connect(0))
      .catch(() => !stopped && (retryTimer = window.setTimeout(() => connect(1), 1000)));
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      socket?.close();
    };
  }, [loadState, receive]);

  // Re-render on a short tick so the office clock moves smoothly, even at 60x speed
  useEffect(() => {
    const timer = setInterval(() => setRealNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const bookings = useMemo(() => applyActions(week, actions), [actions]);
  // Real server time -> working time on the office clock -> minute of the simulated week
  const now = clock ? weekMinuteFromWork(workNow(clock, realNow + serverOffset.current)) : null;

  const act = useCallback(async (action: Action) => post("/api/act", action), []);
  const setSpeed = useCallback(async (speed: number) => post("/api/clock", { speed }), []);
  const reset = useCallback(async () => post("/api/reset", {}), []);

  return {
    ready: clock !== null && now !== null,
    now: now ?? 0,
    speed: clock?.speed ?? 0,
    bookings,
    connected,
    act,
    setSpeed,
    reset,
  };
}

export type Office = ReturnType<typeof useOffice>;
