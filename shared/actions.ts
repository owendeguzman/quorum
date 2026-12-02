import { roomById, YOU } from "./office";
import type { Booking } from "./schedule";
import { CHECK_IN_OPENS, effectiveEnd, isActiveAt, isCancelled, RELEASE_AFTER } from "./status";
import { DAY_END, hhmm } from "./time";

/**
 * What a visitor can do. The browser sends one of these; the server checks it against the rules at the
 * current office time, stamps the time on it and stores it. Every screen then applies the stored list of
 * actions to the simulated week, so they all see the same office.
 */
export type Action =
  | { type: "book"; roomId: string; minutes: number; title?: string }
  | { type: "checkIn"; bookingId: string }
  | { type: "extend"; bookingId: string }
  | { type: "end"; bookingId: string }
  | { type: "release"; bookingId: string }
  | { type: "cancel"; bookingId: string };

/** An action as stored: stamped with the office time it happened (week minutes) and, for a booking, its id. */
export type StoredAction = Action & { at: number; id?: string; by?: string };

export const BOOKING_LENGTHS = [15, 30, 60];
const EXTEND_BY = 15;
const MAX_OWN_BOOKINGS = 3;

export type Check = { ok: true } | { ok: false; reason: string };
const no = (reason: string): Check => ({ ok: false, reason });
const yes: Check = { ok: true };

/** Is the room taken at any point in [from, to)? Future bookings count in full; current ones until they end. */
function clashes(
  bookings: Booking[],
  roomId: string,
  from: number,
  to: number,
  ignoreId?: string,
): Booking | undefined {
  return bookings.find(
    (b) => b.roomId === roomId && b.id !== ignoreId && !isCancelled(b) && b.start < to && from < effectiveEnd(b),
  );
}

/** Checks an action against the rules at office time `t`. */
export function check(action: Action, bookings: Booking[], t: number): Check {
  const minute = Math.floor(t);
  const dayEnd = Math.floor(t / 1440) * 1440 + DAY_END;

  if (action.type === "book") {
    if (!roomById(action.roomId)) return no("That room doesn't exist.");
    if (!BOOKING_LENGTHS.includes(action.minutes)) return no("Book 15, 30 or 60 minutes.");
    const end = minute + action.minutes;
    if (end > dayEnd) return no("The office closes at 18:00.");
    const clash = clashes(bookings, action.roomId, minute, end);
    if (clash) return no(`It's booked from ${hhmm(clash.start)}.`);
    const mine = bookings.filter((b) => b.source === "you" && !isCancelled(b) && effectiveEnd(b) > t);
    if (mine.length >= MAX_OWN_BOOKINGS) return no(`You can hold at most ${MAX_OWN_BOOKINGS} bookings at a time.`);
    return yes;
  }

  const booking = bookings.find((b) => b.id === action.bookingId);
  if (!booking || isCancelled(booking)) return no("That booking no longer exists.");

  switch (action.type) {
    case "checkIn": {
      if (booking.checkInAt !== null && booking.checkInAt <= t) return no("Already checked in.");
      if (t < booking.start - CHECK_IN_OPENS) return no(`Check-in opens at ${hhmm(booking.start - CHECK_IN_OPENS)}.`);
      if (t >= booking.start + RELEASE_AFTER || !isActiveAt(booking, Math.max(t, booking.start)))
        return no("Too late: the room was released.");
      return yes;
    }
    case "extend": {
      if (!isActiveAt(booking, t)) return no("Only a meeting that's on now can be extended.");
      const newEnd = booking.end + EXTEND_BY;
      if (newEnd > dayEnd) return no("The office closes at 18:00.");
      const clash = clashes(bookings, booking.roomId, booking.end, newEnd, booking.id);
      if (clash) return no(`The room is booked from ${hhmm(clash.start)}.`);
      return yes;
    }
    case "end":
    case "release":
      return isActiveAt(booking, t) ? yes : no("Only a meeting that's on now can be ended.");
    case "cancel":
      if (booking.source !== "you") return no("You can only cancel your own bookings.");
      return t < booking.start ? yes : no("It has started. End it instead.");
  }
}

/** Applies stored actions to the simulated week, giving the bookings as they are now. */
export function applyActions(week: Booking[], actions: StoredAction[]): Booking[] {
  const bookings = week.map((b) => ({ ...b }));
  const byId = new Map(bookings.map((b) => [b.id, b]));

  for (const a of actions) {
    if (a.type === "book") {
      const start = Math.floor(a.at);
      const booking: Booking = {
        id: a.id ?? `you-${start}-${a.roomId}`,
        roomId: a.roomId,
        organizerId: YOU.id,
        organizerName: a.by,
        title: a.title?.trim().slice(0, 60) || "Booked by you",
        start,
        end: start + a.minutes,
        invitedIds: [YOU.id],
        attendeeIds: [YOU.id],
        private: false,
        hasAgenda: false,
        source: "you",
        checkInAt: null,
        endedAt: null,
        cancelledAt: null,
      };
      bookings.push(booking);
      byId.set(booking.id, booking);
      continue;
    }
    const b = byId.get(a.bookingId);
    if (!b) continue;
    if (a.type === "checkIn") b.checkInAt = a.at;
    if (a.type === "extend") b.end += EXTEND_BY;
    if (a.type === "end" || a.type === "release") b.endedAt = a.at;
    if (a.type === "cancel") b.cancelledAt = a.at;
    // A meeting ended or released before its simulated check-in: nobody checks in after all
    if ((a.type === "end" || a.type === "release") && b.checkInAt !== null && b.checkInAt > a.at) b.checkInAt = null;
  }
  return bookings.sort((x, y) => x.start - y.start);
}

/** Validates the shape of an action from the network. Returns null if it isn't one. */
export function parseAction(input: unknown): Action | null {
  if (typeof input !== "object" || input === null) return null;
  const a = input as Record<string, unknown>;
  const id = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 80;
  switch (a.type) {
    case "book":
      if (!id(a.roomId) || typeof a.minutes !== "number") return null;
      if (a.title !== undefined && (typeof a.title !== "string" || a.title.length > 60)) return null;
      return { type: "book", roomId: a.roomId as string, minutes: a.minutes, title: a.title as string | undefined };
    case "checkIn":
    case "extend":
    case "end":
    case "release":
    case "cancel":
      return id(a.bookingId) ? { type: a.type, bookingId: a.bookingId as string } : null;
    default:
      return null;
  }
}
