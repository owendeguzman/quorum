import { DurableObject } from "cloudflare:workers";
import { applyActions, check, type Action, type Check, type StoredAction } from "../shared/actions";
import type { ServerMessage } from "../shared/messages";
import { DEMO_SEED, generateWeek, type Booking } from "../shared/schedule";
import { personalHealth, teamHealth, type PersonalHealth, type TeamHealth } from "../shared/health";
import { PEOPLE, YOU } from "../shared/office";
import { facilitiesStats, type FacilitiesStats, type Period } from "../shared/stats";
import { SPEEDS, START_WORK, weekMinuteFromWork, withSpeed, workNow, type OfficeClock } from "../shared/time";

/** A sandbox is wiped and starts fresh after a day, so the demo never fills up with old visits. */
const SANDBOX_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** Enough for a long demo session, and stops anyone filling storage. */
const MAX_ACTIONS = 300;
const DEFAULT_SPEED = 10;
const DEFAULT_HOURLY_COST = 450;
/** Open screens per sandbox. A few tabs is normal; more than this is a script holding sockets open. */
const MAX_SOCKETS = 20;

/**
 * One visitor's demo office. It stores only what the visitor did (bookings, check-ins, ...) and the office
 * clock. The simulated week itself is rebuilt from a fixed seed, so it never needs to be stored.
 *
 * Every open screen (the map, a door panel in another tab) keeps a WebSocket to this object, and every
 * change is pushed to all of them. The sockets use Cloudflare's hibernation API (acceptWebSocket instead
 * of socket.accept), so the object can be evicted from memory while idle and is woken up when a message
 * arrives. An idle sandbox costs nothing while the screens stay connected.
 */
export class Sandbox extends DurableObject<Env> {
  // Same seed every time, so every visitor starts from the same week
  private week: Booking[] = generateWeek(DEMO_SEED);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.createTables();
  }

  private createTables() {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS actions (seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL);
    `);
  }

  // ---------- state ----------

  private meta(key: string): string | null {
    const row = this.ctx.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = ?", key).toArray()[0];
    return row?.value ?? null;
  }

  private setMeta(key: string, value: string) {
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, value);
  }

  /** The office clock runs faster than real time. It is stored as an anchor point plus a speed. */
  private clock(): OfficeClock {
    const stored = this.meta("clock");
    return stored ? (JSON.parse(stored) as OfficeClock) : this.freshClock();
  }

  private freshClock(): OfficeClock {
    return { anchorRealMs: Date.now(), anchorWork: START_WORK, speed: DEFAULT_SPEED };
  }

  private actions(): StoredAction[] {
    return this.ctx.storage.sql
      .exec<{ json: string }>("SELECT json FROM actions ORDER BY seq")
      .toArray()
      .map((row) => JSON.parse(row.json) as StoredAction);
  }

  /**
   * Starts the sandbox on first use, and wipes it once it's a day old. Each start also sets an alarm for a
   * day later, so a sandbox nobody comes back to is deleted too, instead of sitting in storage for good.
   */
  private async ensureFresh() {
    const createdAt = Number(this.meta("createdAt") ?? 0);
    if (createdAt && Date.now() - createdAt < SANDBOX_LIFETIME_MS) return;
    const now = Date.now();
    this.ctx.storage.sql.exec("DELETE FROM actions");
    this.setMeta("createdAt", String(now));
    this.setMeta("clock", JSON.stringify(this.freshClock()));
    await this.ctx.storage.setAlarm(now + SANDBOX_LIFETIME_MS);
  }

  /** A day after the sandbox started: delete everything it stored. A later visit starts a fresh one. */
  async alarm() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    // deleteAll drops the tables too. Recreate them in case this instance is still in memory and gets a visit
    this.createTables();
  }

  private snapshot(): ServerMessage {
    return { type: "snapshot", clock: this.clock(), actions: this.actions(), serverNow: Date.now() };
  }

  private broadcast(message: ServerMessage) {
    const text = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(text);
      } catch {
        // The socket closed while sending. The runtime removes it, nothing to do here
      }
    }
  }

  // ---------- called by the Worker ----------

  async state(): Promise<ServerMessage> {
    await this.ensureFresh();
    return this.snapshot();
  }

  /** The current office time (minute of the week) and the bookings after the visitor's actions. */
  private present() {
    const officeTime = weekMinuteFromWork(workNow(this.clock(), Date.now()));
    return { officeTime, bookings: applyActions(this.week, this.actions()) };
  }

  async stats(period: Period): Promise<FacilitiesStats & { hourlyCost: number }> {
    await this.ensureFresh();
    const { officeTime, bookings } = this.present();
    return { ...facilitiesStats(bookings, officeTime, period), hourlyCost: this.hourlyCost() };
  }

  /**
   * Meeting health for the person asking, by name. People with their own account aren't in the demo
   * office's calendar, so they see Maja's week instead, and are told so (standIn).
   * Team totals are only computed when asked for. The Worker allows that for team leads only.
   */
  async health(
    name: string,
    includeTeam: boolean,
  ): Promise<{ me: PersonalHealth; standIn: boolean; team: TeamHealth | null }> {
    await this.ensureFresh();
    const { officeTime, bookings } = this.present();
    const person = PEOPLE.find((officePerson) => officePerson.name === name) ?? YOU;
    const hourlyCostKr = this.hourlyCost();
    return {
      me: personalHealth(bookings, person.id, hourlyCostKr, officeTime),
      standIn: person.name !== name,
      team: includeTeam ? teamHealth(bookings, person.team, hourlyCostKr, officeTime) : null,
    };
  }

  /** What an hour of one person's time costs, for meeting costs. Set by facilities. */
  hourlyCost(): number {
    return Number(this.meta("hourlyCost") ?? DEFAULT_HOURLY_COST);
  }

  async setHourlyCost(hourlyCostKr: number): Promise<Check> {
    if (!Number.isInteger(hourlyCostKr) || hourlyCostKr < 100 || hourlyCostKr > 5000)
      return { ok: false, reason: "Use a whole number from 100 to 5000 kr." };
    this.setMeta("hourlyCost", String(hourlyCostKr));
    return { ok: true };
  }

  /** Does an action, checked against the rules. `by` is the signed-in person's name, kept on bookings. */
  async act(action: Action, by: string): Promise<Check> {
    await this.ensureFresh();
    const actions = this.actions();
    if (actions.length >= MAX_ACTIONS)
      return { ok: false, reason: "This demo office is full. Reset it to start again." };

    const now = Date.now();
    const officeTime = weekMinuteFromWork(workNow(this.clock(), now));
    const bookings = applyActions(this.week, actions);
    const result = check(action, bookings, officeTime);
    if (!result.ok) return result;

    // Save the action with the office time it happened at. New bookings get an id and the booker's name
    const stored: StoredAction = {
      ...action,
      at: officeTime,
      ...(action.type === "book" ? { id: `you-${actions.length + 1}`, by: by.slice(0, 60) } : {}),
    };
    this.ctx.storage.sql.exec("INSERT INTO actions (json) VALUES (?)", JSON.stringify(stored));
    this.broadcast({ type: "action", action: stored, serverNow: now });
    return result;
  }

  async setSpeed(speed: number): Promise<Check> {
    if (!(SPEEDS as readonly number[]).includes(speed)) return { ok: false, reason: "Unknown speed." };
    await this.ensureFresh();
    // Re-anchors the clock at the current office time, so changing speed doesn't make time jump
    const clock = withSpeed(this.clock(), speed, Date.now());
    this.setMeta("clock", JSON.stringify(clock));
    this.broadcast({ type: "clock", clock, serverNow: Date.now() });
    return { ok: true };
  }

  async reset(): Promise<void> {
    // Marking it as never created makes ensureFresh wipe it right away
    this.setMeta("createdAt", "0");
    await this.ensureFresh();
    this.broadcast(this.snapshot());
  }

  /** Opens a live connection for a screen; it gets the full state straight away, then every change. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS)
      return new Response("Too many open screens for this sandbox", { status: 429 });
    await this.ensureFresh();
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify(this.snapshot()));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    // Screens only listen. The one message they send is a keep-alive ping
    if (message === "ping") socket.send(JSON.stringify({ type: "pong" }));
  }

  async webSocketClose(socket: WebSocket, code: number) {
    // Finish the closing handshake from our side, so the browser sees a clean close
    socket.close(code, "closing");
  }
}
