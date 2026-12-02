import type { StoredAction } from "./actions";
import type { OfficeClock } from "./time";

/** What the server pushes to every open screen over the WebSocket. */
export type ServerMessage =
  | { type: "snapshot"; clock: OfficeClock; actions: StoredAction[]; serverNow: number }
  | { type: "action"; action: StoredAction; serverNow: number }
  | { type: "clock"; clock: OfficeClock; serverNow: number }
  | { type: "pong" };
