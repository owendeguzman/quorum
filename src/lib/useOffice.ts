import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyActions, type Action, type Check, type StoredAction } from "../../shared/actions";
import type { ServerMessage } from "../../shared/messages";
import { DEMO_SEED, generateWeek } from "../../shared/schedule";
import { weekMinuteFromWork, workNow, type OfficeClock } from "../../shared/time";

const week = generateWeek(DEMO_SEED);
const TICK_MS = 250;
const PING_MS = 25_000;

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
 * The live office, as every screen sees it.
 *
 * The server sends the clock and the list of things visitors have done; this hook rebuilds the bookings
 * from those plus the simulated week, and works out the office time four times a second from the clock.
 * Changes arrive over a WebSocket, so a booking made on the map shows up on a door panel in another tab
 * at once.
 */
export function useOffice() {
  const [clock, setClock] = useState<OfficeClock | null>(null);
  const [actions, setActions] = useState<StoredAction[]>([]);
  const [connected, setConnected] = useState(false);
  const serverOffset = useRef(0);
  const [realNow, setRealNow] = useState(Date.now());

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

  // Load the state (which also sets the sandbox cookie), then stay connected, reconnecting if dropped
  useEffect(() => {
    let socket: WebSocket | null = null;
    let ping = 0;
    let retry = 0;
    let stopped = false;

    const connect = (attempt: number) => {
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${protocol}//${location.host}/api/live`);
      socket.onopen = () => {
        setConnected(true);
        attempt = 0;
        ping = window.setInterval(() => socket?.send("ping"), PING_MS);
      };
      socket.onmessage = (event) => receive(JSON.parse(event.data as string) as ServerMessage);
      socket.onclose = () => {
        setConnected(false);
        clearInterval(ping);
        if (!stopped) retry = window.setTimeout(() => connect(attempt + 1), Math.min(10_000, 500 * 2 ** attempt));
      };
    };

    loadState()
      .then(() => !stopped && connect(0))
      .catch(() => !stopped && (retry = window.setTimeout(() => connect(1), 1000)));
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(ping);
      socket?.close();
    };
  }, [loadState, receive]);

  useEffect(() => {
    const timer = setInterval(() => setRealNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const bookings = useMemo(() => applyActions(week, actions), [actions]);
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
